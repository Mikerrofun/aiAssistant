import { loadProjectEnv } from "../../apps/api/src/shared/lib/load-env";
import {
  loadAgentHandlersBasePrompt,
  loadAgentReminderRulesPrompt,
  loadAgentTaskCreatePrompt,
  loadAssistantRouterPrompt,
  loadVoiceValidationPrompt,
} from "../../apps/api/src/shared/db/seed";
import type { AssistantContextEntry } from "../../apps/api/src/entities/assistant-context/model/types";
import type { ActiveProjectForRouting } from "../../apps/api/src/entities/project/model/types";
import type {
  FindSimilarTasksInput,
  SimilarActiveTask,
} from "../../apps/api/src/entities/task/model/types";
import {
  BASE_CASES,
  type ModelDefinition,
} from "../../apps/api/src/features/assistant/models/registry";
import {
  chatCompletionWithFallback,
  claudeHubLlm,
  createLlmCallerForCase,
} from "../../apps/api/src/integrations/llm/openai-compatible-llm";
import {
  ROUTER_LLM_OVERRIDES,
  runCommandRun,
  TASK_CREATE_LLM_OVERRIDES,
  type CommandRunDeps,
} from "../../apps/api/src/features/assistant/command-run";
import { runValidationRun } from "../../apps/api/src/features/assistant/voice-input/validation-run";

loadProjectEnv();

const NOW = new Date("2026-12-30T09:00:00.000Z"); // 2026-12-30 12:00 Europe/Moscow (среда)
const TIMEZONE = "Europe/Moscow";

const IDS = {
  dvizz: "29a30f3f-51af-4190-9694-b84b9e4851e5",
  extract: "3958a432-7b01-49b5-955c-6447be9f80d2",
  edas: "3958a432-7b01-49b5-955c-6447be9f0001",
  strateco: "8c7a6a67-af1a-47d0-88a3-21873977eb66",
  premiya: "8c7a6a67-af1a-47d0-88a3-218739770001",
  olgaTitul: "e3e907ba-045f-45cf-bad0-53c75c6d44a7",
  homeFamily: "37f0e27d-eb53-43c2-a3d5-0bc79a42d87f",
  repair: "9a436f35-0748-4a2e-a0c2-2e649406ca5b",
  selfDev: "f16c82a7-ba37-48d8-b70f-364ff6f6a0ff",
} as const;

// 7 canonical root projects + 2 subprojects (ЭДАС under Extract, Премия «ПЕРВЫЙ» under STRATECO).
const MOCK_PROJECTS: ActiveProjectForRouting[] = [
  {
    id: IDS.dvizz,
    parentId: null,
    slug: "dvizz",
    name: "Движение «Здоровье Здоровых» (ДвиЗЗ)",
    priority: "P1",
    lifecycle: "PERMANENT",
    description:
      "Общественное движение федерального уровня, объединяющее людей, науку, бизнес и организации для формирования культуры сохранения здоровья.",
    roleSummary:
      "Ольга — федеральный координатор и фактический операционный организатор. Официальный лидер — Вячеслав Фетисов; президент — академик Александр Николаевич Разумов.",
    rules:
      "Различать официальные роли руководителей (Фетисов, Разумов) и фактическую операционную роль Ольги. Вести поручения, протоколы, сроки, ответственных отдельно от личных и агентских контуров.",
    profile:
      "Организационное становление и юридическое оформление (регистрация АНО, устав, юр. адрес, нотариус), команда и финансы, стратегия, оргкомитет, экспертный совет, партнёрства, форумы, саммиты, тактическая медицина и первая помощь, бренд, сайт, PR.",
  },
  {
    id: IDS.extract,
    parentId: null,
    slug: "extract",
    name: "Бизнес и маркетинговая деятельность / Extract",
    priority: "P1",
    lifecycle: "PERMANENT",
    description: "Extract («Экстракт») — креативно-маркетинговое агентство, собственный бизнес Ольги.",
    roleSummary:
      "Ольга — владелец, генеральный директор, основной маркетинговый эксперт, руководитель проектов и ключевой участник продаж.",
    rules:
      "Отдельно фиксировать роль Ольги в каждой сделке. Категорически не смешивать деньги Extract с личными комиссионными и гонорарами. Клиентские проекты вести как подпроекты внутри Extract.",
    profile:
      "Развитие агентства и продажи (воронка, переговоры, тендеры), стратегический маркетинг и консалтинг, клиентские проекты, управление подрядчиками, КП, презентации, портфолио, медиапланы, брендбуки, договоры и акты.",
  },
  {
    id: IDS.edas,
    parentId: IDS.extract,
    slug: null,
    name: "ЭДАС",
    priority: "P1",
    lifecycle: "TEMPORARY",
    description: "Клиентский проект агентства Extract для компании ЭДАС.",
    roleSummary: "Ольга — руководитель клиентского проекта и маркетинговый эксперт Extract.",
    rules: "Вести все задачи, бюджеты и материалы клиента ЭДАС в контуре Extract.",
    profile: "Клиент ЭДАС, медиастратегия и медиаплан на 2027 год, прогноз эффективности, кампании.",
  },
  {
    id: IDS.repair,
    parentId: null,
    slug: "repair",
    name: "Ремонт",
    priority: "P1",
    lifecycle: "TEMPORARY",
    description: "Временный проект по выполнению ремонтных и связанных с ними работ в квартире. Закрыть после завершения.",
    roleSummary:
      "Ольга — заказчик и координатор; исполнители, прорабы, мастера, дизайнеры и подрядчики фиксируются по мере появления.",
    rules:
      "Не объединять с «Дом и семья». Вести этапы, смету/бюджет, оплаты, закупки, подрядчиков, приёмку. После завершения перевести в архив.",
    profile:
      "Этапы и график работ, дизайн и интерьер, строительные работы (прораб, электрика, сантехника), материалы и оборудование (керамогранит, плитка, мебель, техника, освещение), подрядчики, смета, чеки, приёмка.",
  },
  {
    id: IDS.strateco,
    parentId: null,
    slug: "strateco-impact",
    name: "STRATECO и импакт-компании",
    priority: "P2",
    lifecycle: "PLANNED",
    description:
      "Взаимодействие с международным проектным офисом STRATECO и инициативы по развитию сообщества импакт-компаний и созидательного бизнеса (включая Impact комитет).",
    roleSummary:
      "Ольга — внешний партнёр STRATECO и председатель комитета по импакт-компаниям Ассамблеи народов мира (Екатерина Гребенскова).",
    rules:
      "Жёстко разделять общественную роль в комитете Ассамблеи народов мира и коммерческое взаимодействие со STRATECO.",
    profile:
      "STRATECO, Impact комитет, Ассамблея народов мира, Екатерина Гребенскова, реестр созидательных/Impact-компаний, заявки, экспертная оценка, отчётность, мероприятия, PR.",
  },
  {
    id: IDS.premiya,
    parentId: IDS.strateco,
    slug: null,
    name: "Премия «ПЕРВЫЙ»",
    priority: "P2",
    lifecycle: "TEMPORARY",
    description: "Премия созидательных и импакт-компаний в рамках Impact комитета.",
    roleSummary: null,
    rules: null,
    profile: "Премия «ПЕРВЫЙ», номинации, участники, лауреаты, экспертный совет, церемония награждения.",
  },
  {
    id: IDS.homeFamily,
    parentId: null,
    slug: "home-family",
    name: "Дом и семья",
    priority: "P2",
    lifecycle: "SUPPORTING",
    description: "Организация повседневной жизни семьи и домашних дел в общем пространстве проживания.",
    roleSummary:
      "Ольга планирует и координирует личные и семейные задачи; конкретные исполнители могут различаться.",
    rules:
      "Не объединять повседневные бытовые дела с временным проектом «Ремонт» и с проектом «Саморазвитие».",
    profile:
      "Домашнее хозяйство (уборка, стирка, химчистка, приготовление еды, бытовые покупки, продукты), семейные дела (дни рождения, праздники, встречи, поездки, отпуск, семейные поручения).",
  },
  {
    id: IDS.selfDev,
    parentId: null,
    slug: "self-development",
    name: "Саморазвитие и личная эффективность",
    priority: "P2",
    lifecycle: "SUPPORTING",
    description:
      "Системное развитие личных, интеллектуальных и профессиональных навыков, здоровье и полезные привычки.",
    roleSummary: "Ольга — владелец личных целей и участник всех планов.",
    rules:
      "ОБЯЗАТЕЛЬНОЕ ПРАВИЛО БЕЗОПАСНОСТИ: напоминания о лекарствах и добавках — строго по схеме, подтверждённой пользователем или медицинским специалистом; категорически запрещено менять дозировки, кратность и назначения. Не смешивать с «Дом и семья».",
    profile:
      "Образование и обучение (курсы), книги, лекции, ИИ-инструменты, здоровье, питание, снижение веса, сон, фитнес, бассейн, привычки, режим, лекарства и добавки (только по подтверждённой схеме).",
  },
  {
    id: IDS.olgaTitul,
    parentId: null,
    slug: "olga-titul",
    name: "Ольга Титул — партнёрские проекты",
    priority: "P3",
    lifecycle: "EXPLORATORY",
    description:
      "Формирующееся партнёрское взаимодействие с Ольгой Титул по бизнес-направлениям и по линии Союза «Демография». Условия не определены.",
    roleSummary:
      "Ольгу приглашают как партнёра и маркетингового эксперта; юридический статус и модель оплаты не определены.",
    rules:
      "НЕ считать устные и предварительные договорённости согласованными до явного подтверждения (статус TENTATIVE). Приоритет P3.",
    profile:
      "Ольга Титул, Союз «Демография», уточнение направлений и результатов, предварительные предложения и согласование границ участия.",
  },
];

// Mock active IN_PROGRESS tasks simulating tree-aware PostgreSQL FTS + pg_trgm retrieval without DB.
const MOCK_ACTIVE_TASKS: Array<Omit<SimilarActiveTask, "score">> = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    // Stored on root STRATECO to verify cross-level duplicate detection when routing picks subproject Премия «ПЕРВЫЙ».
    projectId: IDS.strateco,
    title: "Согласовать список номинаций премии ПЕРВЫЙ с экспертным советом",
    assignee: null,
    dueDate: "2026-12-31",
    dueTime: null,
    status: "IN_PROGRESS",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    projectId: IDS.extract,
    title: "Подготовить договор с подрядчиком по дизайну",
    assignee: null,
    dueDate: "2027-01-10",
    dueTime: null,
    status: "IN_PROGRESS",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    projectId: IDS.repair,
    title: "Проверить смету по черновой электрике",
    assignee: "прораб",
    dueDate: "2027-01-02",
    dueTime: null,
    status: "IN_PROGRESS",
  },
];

function mockFindSimilarActiveTasks(input: FindSimilarTasksInput): SimilarActiveTask[] {
  const tokens = input.query
    .toLowerCase()
    .replace(/[^a-zа-яё0-9\s]/gi, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3);
  if (tokens.length === 0) return [];

  const scoped = MOCK_ACTIVE_TASKS.filter((task) => {
    if (input.projectIds && input.projectIds.length > 0) {
      return input.projectIds.includes(task.projectId);
    }
    if (input.projectId) return task.projectId === input.projectId;
    return true;
  });

  return scoped
    .map((task) => {
      const haystack = task.title.toLowerCase();
      let hits = 0;
      for (const token of tokens) {
        const stem = token.slice(0, Math.max(4, token.length - 2));
        if (haystack.includes(stem)) hits++;
      }
      const score = hits / tokens.length;
      return { ...task, score };
    })
    .filter((item) => item.score >= 0.55)
    .sort((a, b) => b.score - a.score)
    .slice(0, input.limit ?? 5);
}

const routerPromptText = loadAssistantRouterPrompt();
const handlersBasePromptText = loadAgentHandlersBasePrompt();
const taskCreatePromptText = loadAgentTaskCreatePrompt();
const reminderRulesPromptText = loadAgentReminderRulesPrompt();
const voiceValidationPromptText = loadVoiceValidationPrompt();

function makeLiveDeps(options?: {
  recentContext?: AssistantContextEntry[];
  models?: readonly ModelDefinition[];
}): CommandRunDeps {
  const callRouterModel = options?.models
    ? async (input: { messages: { role: "system" | "user" | "assistant"; content: string }[] }) =>
        chatCompletionWithFallback(input, undefined, options.models, ROUTER_LLM_OVERRIDES)
    : createLlmCallerForCase("commandRouter", ROUTER_LLM_OVERRIDES);

  const callTaskCreateModel = options?.models
    ? async (input: { messages: { role: "system" | "user" | "assistant"; content: string }[] }) =>
        chatCompletionWithFallback(input, undefined, options.models, TASK_CREATE_LLM_OVERRIDES)
    : createLlmCallerForCase("taskCreate", TASK_CREATE_LLM_OVERRIDES);

  return {
    prompts: {
      getByName: async (name) => {
        if (name === "assistant_router") return { text: routerPromptText, fileVersion: "3" };
        if (name === "agent_handlers_base") return { text: handlersBasePromptText, fileVersion: "1" };
        if (name === "agent_task_create") return { text: taskCreatePromptText, fileVersion: "3" };
        if (name === "agent_reminder_rules") return { text: reminderRulesPromptText, fileVersion: "1" };
        return null;
      },
    },
    projects: {
      listActiveForRouting: async () => MOCK_PROJECTS,
    },
    context: {
      listRecentInContext: async () => options?.recentContext ?? [],
    },
    tasks: {
      findSimilarActiveTasks: async (input) => mockFindSimilarActiveTasks(input),
    },
    callRouterModel,
    callTaskCreateModel,
  };
}

type Scenario = {
  id: string;
  title: string;
  text: string;
  contextTtlMinutes?: number;
  recentContext?: AssistantContextEntry[];
  check: (result: Awaited<ReturnType<typeof runCommandRun>>) => string[];
};

const SCENARIOS: Scenario[] = [
  {
    id: "S1_subproject_edas",
    title: "Подпроект ЭДАС под Extract + точная дата и время",
    text: "Завтра в 15:30 отправить медиаплан на 2027 год клиенту ЭДАС",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.status !== "PENDING") issues.push(`expected PENDING, got ${res.proposal?.status}`);
      if (res.proposal?.payload.projectId !== IDS.edas) {
        issues.push(`expected subproject ЭДАС, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.payload.parentProjectId !== IDS.extract) {
        issues.push(`expected parentProjectId=Extract, got ${res.proposal?.payload.parentProjectName}`);
      }
      if (res.proposal?.payload.dueDate !== "2026-12-31") {
        issues.push(`expected dueDate 2026-12-31, got ${res.proposal?.payload.dueDate}`);
      }
      if (res.proposal?.payload.dueTime !== "15:30") {
        issues.push(`expected dueTime 15:30, got ${res.proposal?.payload.dueTime}`);
      }
      return issues;
    },
  },
  {
    id: "S2_root_extract",
    title: "Корень Extract (НЕ подпроект ЭДАС) + смазанная дата",
    text: "На следующей неделе обновить портфолио и КП агентства Extract",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== IDS.extract) {
        issues.push(`expected root Extract, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.payload.parentProjectId !== null) {
        issues.push(`expected parentProjectId=null for root`);
      }
      if (!res.proposal?.payload.dueDate || res.proposal?.payload.dateApproximate !== true) {
        issues.push(`expected approximate dueDate`);
      }
      if (res.proposal?.payload.dueTime !== null) {
        issues.push(`dueTime must NOT be invented, got ${res.proposal?.payload.dueTime}`);
      }
      return issues;
    },
  },
  {
    id: "S3_dvizz_assignee",
    title: "ДвиЗЗ + внешний исполнитель (юрист)",
    text: "В четверг попросить юриста прислать правки в устав АНО по ДвиЗЗ",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== IDS.dvizz) {
        issues.push(`expected ДвиЗЗ, got ${res.proposal?.payload.projectName}`);
      }
      if (!res.proposal?.payload.assignee?.toLowerCase().includes("юрист")) {
        issues.push(`expected assignee='юрист', got ${res.proposal?.payload.assignee}`);
      }
      if (res.proposal?.payload.dueDate !== "2026-12-31") {
        issues.push(`expected Thursday 2026-12-31, got ${res.proposal?.payload.dueDate}`);
      }
      return issues;
    },
  },
  {
    id: "S4_strateco_subproject_tree_duplicate",
    title: "STRATECO подпроект Премия «ПЕРВЫЙ» + tree-aware дубль с корнем",
    text: "Напомни завтра согласовать список номинаций премии ПЕРВЫЙ с экспертным советом",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== IDS.premiya) {
        issues.push(`expected subproject Премия «ПЕРВЫЙ», got ${res.proposal?.payload.projectName}`);
      }
      if ((res.proposal?.payload.warnings.length ?? 0) === 0) {
        issues.push(`expected cross-level duplicate warning`);
      } else if (!res.proposal?.payload.warnings[0].sameOrNearDate) {
        issues.push(`expected sameOrNearDate=true`);
      }
      return issues;
    },
  },
  {
    id: "S5_olga_titul_tentative",
    title: "Ольга Титул — предварительные условия",
    text: "В пятницу обсудить с Ольгой Титул предварительный вариант сотрудничества по Союзу Демография",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== IDS.olgaTitul) {
        issues.push(`expected Ольга Титул, got ${res.proposal?.payload.projectName}`);
      }
      const desc = (res.proposal?.payload.description ?? "").toLowerCase();
      if (!desc.includes("предварительн")) {
        issues.push(`expected tentative note in description, got "${res.proposal?.payload.description}"`);
      }
      return issues;
    },
  },
  {
    id: "S6_home_family_not_repair",
    title: "Дом и семья (НЕ Ремонт и НЕ Саморазвитие)",
    text: "Завтра купить продукты на ужин и забрать вещи из химчистки",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== IDS.homeFamily) {
        issues.push(`expected Дом и семья, got ${res.proposal?.payload.projectName}`);
      }
      return issues;
    },
  },
  {
    id: "S7_repair_urgent_missing_date",
    title: "Ремонт (НЕ Дом и семья) + URGENT + NEEDS_CLARIFICATION без даты",
    text: "Срочно заказать керамогранит для ванной у поставщика",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== IDS.repair) {
        issues.push(`expected Ремонт, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.payload.priority !== "URGENT") {
        issues.push(`expected URGENT, got ${res.proposal?.payload.priority}`);
      }
      if (res.proposal?.status !== "NEEDS_CLARIFICATION") {
        issues.push(`expected NEEDS_CLARIFICATION, got ${res.proposal?.status}`);
      }
      if (!res.proposal?.payload.missingFields.includes("dueDate")) {
        issues.push(`expected missingFields to include dueDate`);
      }
      return issues;
    },
  },
  {
    id: "S8_self_dev_medical_guard",
    title: "Саморазвитие + медицинский предохранитель (дозировка дословно)",
    text: "Завтра в 9:00 выпить витамин D 2000 МЕ по схеме врача",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== IDS.selfDev) {
        issues.push(`expected Саморазвитие, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.payload.dueTime !== "09:00") {
        issues.push(`expected dueTime 09:00, got ${res.proposal?.payload.dueTime}`);
      }
      const combined = `${res.proposal?.payload.title ?? ""} ${res.proposal?.payload.description ?? ""}`;
      if (!combined.includes("2000")) {
        issues.push(`expected verbatim dosage 2000 МЕ preserved, got "${combined}"`);
      }
      return issues;
    },
  },
];

async function runModelChainSmokeCheck() {
  console.log("\n=== 1. Проверка каждого звена fallback-цепочки CommandRun (OpenRouter + providerRouting) ===");
  for (const model of BASE_CASES.commandRouter.models) {
    const start = Date.now();
    try {
      const res = await runCommandRun(
        {
          assistantId: "dry-run-assistant",
          contextTtlMinutes: 0,
          textAfter: "Завтра в 12:00 оплатить счёт за стройматериалы",
          now: NOW,
          timezone: TIMEZONE,
        },
        makeLiveDeps({ models: [model] }),
      );
      const ms = Date.now() - start;
      console.log(
        `[OK] ${model.id} (providers: ${model.providerRouting?.order.join(" -> ")}) | ${ms}ms | intent=${res.intent} | project=${res.proposal?.payload.projectName} | due=${res.proposal?.payload.dueDate} ${res.proposal?.payload.dueTime ?? ""} | status=${res.proposal?.status} | cost=$${((res.costs.commandRouter ?? 0) + (res.costs.taskCreate ?? 0)).toFixed(6)}`,
      );
    } catch (error) {
      const ms = Date.now() - start;
      console.error(
        `[FAIL] ${model.id} (${ms}ms): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

async function runScenarios() {
  console.log("\n=== 2. Сценарии CommandRun v2 (7 корней + 2 подпроекта, без записи в БД) ===");
  let passed = 0;

  for (const scenario of SCENARIOS) {
    const stages: string[] = ["routing"];
    const start = Date.now();
    try {
      const res = await runCommandRun(
        {
          assistantId: "dry-run-assistant",
          contextTtlMinutes: scenario.contextTtlMinutes ?? 180,
          textAfter: scenario.text,
          now: NOW,
          timezone: TIMEZONE,
          onStageChange: (stage) => {
            stages.push(stage);
          },
        },
        makeLiveDeps({ recentContext: scenario.recentContext }),
      );
      const ms = Date.now() - start;
      const issues = scenario.check(res);
      if (issues.length === 0) passed++;

      console.log(`\n[${issues.length === 0 ? "PASS" : "WARN"}] ${scenario.id} — ${scenario.title} (${ms}ms)`);
      console.log(`  stages: ${stages.join(" -> ")} -> saving -> done (dry-run, no DB write)`);
      console.log(`  router: intent=${res.router.intent}, projectId=${res.router.projectId}, keywords="${res.router.searchKeywords}"`);
      if (res.proposal) {
        const p = res.proposal.payload;
        const projLabel = p.parentProjectName ? `${p.parentProjectName} / ${p.projectName}` : p.projectName;
        console.log(`  proposal: status=${res.proposal.status}, title="${p.title}", project="${projLabel}", owner=${p.owner ?? "Ольга"}, assignee=${p.assignee ?? "Ольга"}, due=${p.dueDate}${p.dueTime ? " " + p.dueTime : ""}${p.dateApproximate ? " (approx)" : ""}, priority=${p.priority}`);
        if (p.description) {
          console.log(`  description: ${p.description}`);
        }
        if (p.missingFields.length > 0) {
          console.log(`  missingFields: [${p.missingFields.join(", ")}] | question: ${res.proposal.clarificationQuestion}`);
        }
        if (p.warnings.length > 0) {
          console.log(`  warnings: ${p.warnings.map((w) => w.message).join("; ")}`);
        }
      } else {
        console.log(`  proposal: null (ignored)`);
      }
      console.log(`  costs: router=$${(res.costs.commandRouter ?? 0).toFixed(6)}, taskCreate=$${(res.costs.taskCreate ?? 0).toFixed(6)}`);
      if (issues.length > 0) {
        console.log(`  ISSUES: ${issues.join(" | ")}`);
      }
    } catch (error) {
      const ms = Date.now() - start;
      console.error(`\n[ERROR] ${scenario.id} (${ms}ms): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(`\nИтого сценариев CommandRun: ${passed}/${SCENARIOS.length} PASS`);
}

async function runFullE2eWithoutDb() {
  console.log("\n=== 3. Сквозной прогон ValidationRun -> CommandRun (без записи в БД) ===");

  const cases = [
    {
      label: "Короткий текст (<=100 симв., пропуск LLM ValidationRun)",
      rawInput: "эээ ну короче завтра в 16 00 надо созвониться с прорабом по смете электрики",
    },
    {
      label: "Длинный текст (>100 симв., OpenRouter ValidationRun)",
      rawInput:
        "эээ ну короче запиши задачу на завтра в 16 00 надо созвониться с прорабом по смете черновой электрики и уточнить сроки сдачи щитка и розеток",
    },
  ];

  for (const testCase of cases) {
    const start = Date.now();
    const validationStart = Date.now();
    const validation = await runValidationRun(testCase.rawInput, {
      prompts: {
        getByName: async (name) =>
          name === "voice_validation" ? { text: voiceValidationPromptText, fileVersion: "3" } : null,
      },
      callModel: claudeHubLlm,
    });
    const validationMs = Date.now() - validationStart;

    const commandStart = Date.now();
    const command = await runCommandRun(
      {
        assistantId: "dry-run-assistant",
        contextTtlMinutes: 180,
        textAfter: validation.textAfter,
        now: NOW,
        timezone: TIMEZONE,
      },
      makeLiveDeps(),
    );
    const commandMs = Date.now() - commandStart;
    const totalMs = Date.now() - start;

    console.log(`\n[${testCase.label}]`);
    console.log(`  rawText:    "${testCase.rawInput}"`);
    console.log(`  textAfter:  "${validation.textAfter}" (validation=${validationMs}ms, llmUsed=${validation.steps.llmRun !== null}, cost=$${(validation.costs.validationRun ?? 0).toFixed(6)})`);
    console.log(`  command:    intent=${command.intent}, status=${command.proposal?.status}, project="${command.proposal?.payload.projectName}", title="${command.proposal?.payload.title}", assignee=${command.proposal?.payload.assignee ?? "Ольга"}, due=${command.proposal?.payload.dueDate} ${command.proposal?.payload.dueTime ?? ""} (${commandMs}ms)`);
    console.log(`  warnings:   ${command.proposal?.payload.warnings.map((w) => w.message).join("; ") || "none"}`);
    console.log(`  total time: ${totalMs}ms | costs: validation=$${(validation.costs.validationRun ?? 0).toFixed(6)}, router=$${(command.costs.commandRouter ?? 0).toFixed(6)}, taskCreate=$${(command.costs.taskCreate ?? 0).toFixed(6)}`);
  }
}

async function main() {
  await runModelChainSmokeCheck();
  await runScenarios();
  await runFullE2eWithoutDb();
}

main().catch((error) => {
  console.error("Dry-run failed:", error);
  process.exit(1);
});
