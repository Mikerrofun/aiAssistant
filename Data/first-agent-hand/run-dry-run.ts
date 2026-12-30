import { loadProjectEnv } from "../../apps/api/src/shared/lib/load-env";
import {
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

// Exact 5 projects matching ProjectsLittleData.md and live DB UUIDs (read-only mock, zero DB writes).
const MOCK_PROJECTS: ActiveProjectForRouting[] = [
  {
    id: "60c2b3bd-033d-490d-a63e-aee65918a088",
    name: "Саморазвитие",
    description: "Личное развитие, обучение и совершенствование компетенций.",
    profile:
      "Образование (курсы, программы обучения), Интеллектуальное развитие (книги, лекции, исследования), Личностное развитие, Здоровье и физическая форма (питание, тренировки, снижение веса, сон, привычки), Навыки, Индивидуальные цели.",
  },
  {
    id: "3ad5da95-ff05-4e5b-8580-894406a61f13",
    name: "Движение «Здоровье Здоровых»",
    description: "Создание, организационное становление и развитие общественного движения.",
    profile:
      "Стратегия и концепция, Организационная структура (комитет, совет, регионы), Юридические документы (создание и регистрация АНО, устав, юридический адрес, нотариус), Брендинг и цифровые ресурсы (логотип, брендбук, сайт), Развитие движения, Мероприятия (форумы, саммиты), PR и коммуникации, Партнёрства.",
  },
  {
    id: "fded6211-7595-4745-9dd6-981ac0f0680a",
    name: "Impact комитет",
    description: "Деятельность комитета по Impact и созидательному капиталу.",
    profile:
      "Стратегия и деятельность комитета, Организационная структура и экспертный совет, Ассамблея народов мира, Премия «ПЕРВЫЙ» (номинации, участники, лауреаты, церемония), Реестр Impact-компаний (заявки, решения), Экспертная работа, PR и продвижение, Партнёрства, Отчётность и документы.",
  },
  {
    id: "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7",
    name: "Экстракт",
    description: "Маркетинговое и рекламное агентство.",
    profile:
      "Управление агентством, Материалы агентства (КП, портфолио, презентации), Клиенты и клиентские проекты (отдельная клиентская папка для каждого заказчика, например клиент ЭДАС — медиастратегия и медиаплан на 2027 год), Маркетинговые и рекламные материалы (медиапланы, кампании, брендбуки, аналитика), Продажи и тендеры, Финансы и бухгалтерия, Юридические документы (договоры, акты), Подрядчики и партнёры.",
  },
  {
    id: "f194a21a-fa6b-476f-88e2-e199ab9301e6",
    name: "Ремонт",
    description: "Планирование и выполнение ремонтных работ в квартире.",
    profile:
      "Планирование (этапы, график), Дизайн и интерьер (планировка, визуализации), Строительные работы (прораб, электрика, сантехника, сроки), Материалы и оборудование (керамогранит, плитка, мебель, техника, освещение), Подрядчики и поставщики, Финансы и смета (бюджет, расходы, платежи), Документы и договоры (счета, чеки), Задачи и приёмка.",
  },
];

// Mock active IN_PROGRESS tasks simulating PostgreSQL FTS + pg_trgm retrieval without DB.
const MOCK_ACTIVE_TASKS: Array<Omit<SimilarActiveTask, "score">> = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    projectId: "fded6211-7595-4745-9dd6-981ac0f0680a",
    title: "Согласовать список номинаций премии ПЕРВЫЙ с экспертным советом",
    dueDate: "2026-12-31",
    dueTime: null,
    status: "IN_PROGRESS",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    projectId: "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7",
    title: "Подготовить договор с подрядчиком по дизайну",
    dueDate: "2027-01-10",
    dueTime: null,
    status: "IN_PROGRESS",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    projectId: "f194a21a-fa6b-476f-88e2-e199ab9301e6",
    title: "Проверить смету по черновой электрике",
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
    if (input.projectId) return task.projectId === input.projectId;
    if (input.projectIds && input.projectIds.length > 0) {
      return input.projectIds.includes(task.projectId);
    }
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
const taskCreatePromptText = loadAgentTaskCreatePrompt();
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
        if (name === "assistant_router") return { text: routerPromptText, fileVersion: "1" };
        if (name === "agent_task_create") return { text: taskCreatePromptText, fileVersion: "1" };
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
    id: "S1_exact_date_time_extract",
    title: "Точная дата + время + проект Экстракт (ЭДАС)",
    text: "Завтра в 15:30 отправить медиаплан на 2027 год клиенту ЭДАС и приложить прогноз эффективности",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.status !== "PENDING") issues.push(`expected PENDING, got ${res.proposal?.status}`);
      if (res.proposal?.payload.projectId !== "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7") {
        issues.push(`expected Экстракт, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.payload.dueDate !== "2026-12-31") {
        issues.push(`expected dueDate 2026-12-31, got ${res.proposal?.payload.dueDate}`);
      }
      if (res.proposal?.payload.dueTime !== "15:30") {
        issues.push(`expected dueTime 15:30, got ${res.proposal?.payload.dueTime}`);
      }
      if (res.proposal?.payload.dateApproximate !== false) {
        issues.push(`expected dateApproximate=false`);
      }
      return issues;
    },
  },
  {
    id: "S2_approx_date_no_time_ano",
    title: "Смазанная дата + без времени + Здоровье Здоровых (устав АНО)",
    text: "На следующей неделе согласовать с юристом правки в устав АНО",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== "3ad5da95-ff05-4e5b-8580-894406a61f13") {
        issues.push(`expected Здоровье Здоровых, got ${res.proposal?.payload.projectName}`);
      }
      if (!res.proposal?.payload.dueDate) issues.push(`expected approximate dueDate, got null`);
      if (res.proposal?.payload.dueTime !== null) {
        issues.push(`dueTime must NOT be invented, got ${res.proposal?.payload.dueTime}`);
      }
      if (res.proposal?.payload.dateApproximate !== true) {
        issues.push(`expected dateApproximate=true, got ${res.proposal?.payload.dateApproximate}`);
      }
      return issues;
    },
  },
  {
    id: "S3_duplicate_warning_impact",
    title: "Предупреждение о дубле + Impact комитет (Премия ПЕРВЫЙ)",
    text: "Напомни завтра согласовать список номинаций премии ПЕРВЫЙ с экспертным советом",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== "fded6211-7595-4745-9dd6-981ac0f0680a") {
        issues.push(`expected Impact комитет, got ${res.proposal?.payload.projectName}`);
      }
      if ((res.proposal?.payload.warnings.length ?? 0) === 0) {
        issues.push(`expected duplicate warning for similar task`);
      } else if (!res.proposal?.payload.warnings[0].sameOrNearDate) {
        issues.push(`expected sameOrNearDate=true on warning`);
      }
      return issues;
    },
  },
  {
    id: "S4_missing_date_urgent_repair",
    title: "Без даты (NEEDS_CLARIFICATION) + URGENT + Ремонт",
    text: "Срочно заказать керамогранит для ванной у поставщика",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== "f194a21a-fa6b-476f-88e2-e199ab9301e6") {
        issues.push(`expected Ремонт, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.payload.priority !== "URGENT") {
        issues.push(`expected URGENT, got ${res.proposal?.payload.priority}`);
      }
      if (res.proposal?.payload.dueDate !== null) {
        issues.push(`expected dueDate=null, got ${res.proposal?.payload.dueDate}`);
      }
      if (res.proposal?.payload.dueTime !== null) {
        issues.push(`expected dueTime=null, got ${res.proposal?.payload.dueTime}`);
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
    id: "S5_missing_project_clarification",
    title: "Неясный проект (NEEDS_CLARIFICATION)",
    text: "Послезавтра в 11:00 позвонить Ивану и обсудить детали",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.dueDate !== "2027-01-01") {
        issues.push(`expected dueDate 2027-01-01, got ${res.proposal?.payload.dueDate}`);
      }
      if (res.proposal?.payload.dueTime !== "11:00") {
        issues.push(`expected dueTime 11:00, got ${res.proposal?.payload.dueTime}`);
      }
      if (res.proposal?.payload.projectId !== null) {
        issues.push(`expected projectId=null for ambiguous request, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.status !== "NEEDS_CLARIFICATION") {
        issues.push(`expected NEEDS_CLARIFICATION, got ${res.proposal?.status}`);
      }
      return issues;
    },
  },
  {
    id: "S6_dialog_context_carryover",
    title: "Подхват проекта из assistant_context",
    text: "И напомни в пятницу в 10 утра отправить документы нотариусу",
    recentContext: [
      {
        id: "ctx-1",
        assistantId: "mock-assistant",
        runId: "prev-run",
        role: "USER",
        pendingActionId: null,
        metadata: { intent: "task.create", projectId: "3ad5da95-ff05-4e5b-8580-894406a61f13" },
        text: "По движению Здоровье Здоровых нужно доделать регистрацию АНО",
        status: "IN_CONTEXT",
        createdAt: new Date(NOW.getTime() - 5 * 60_000),
      },
    ],
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== "3ad5da95-ff05-4e5b-8580-894406a61f13") {
        issues.push(`expected Здоровье Здоровых from context, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.payload.dueDate !== "2027-01-01") {
        issues.push(`expected Friday 2027-01-01, got ${res.proposal?.payload.dueDate}`);
      }
      if (res.proposal?.payload.dueTime !== "10:00") {
        issues.push(`expected 10:00, got ${res.proposal?.payload.dueTime}`);
      }
      return issues;
    },
  },
  {
    id: "S7_self_development_weekday",
    title: "Саморазвитие + день недели без времени",
    text: "В понедельник записаться на тренировку и обновить план питания",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "proposed") issues.push(`expected proposed, got ${res.outcome}`);
      if (res.proposal?.payload.projectId !== "60c2b3bd-033d-490d-a63e-aee65918a088") {
        issues.push(`expected Саморазвитие, got ${res.proposal?.payload.projectName}`);
      }
      if (res.proposal?.payload.dueDate !== "2027-01-04") {
        issues.push(`expected Monday 2027-01-04, got ${res.proposal?.payload.dueDate}`);
      }
      if (res.proposal?.payload.dueTime !== null) {
        issues.push(`expected dueTime=null, got ${res.proposal?.payload.dueTime}`);
      }
      return issues;
    },
  },
  {
    id: "S8_unknown_intent",
    title: "intent = unknown (не задача)",
    text: "Привет! Просто проверяю связь, ничего создавать не нужно.",
    check: (res) => {
      const issues: string[] = [];
      if (res.outcome !== "ignored") issues.push(`expected ignored, got ${res.outcome}`);
      if (res.intent !== "unknown") issues.push(`expected unknown, got ${res.intent}`);
      if (res.proposal !== null) issues.push(`expected proposal=null`);
      if (res.costs.taskCreate !== undefined) issues.push(`taskCreate should not have been called`);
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
  console.log("\n=== 2. Сценарии CommandRun на реальных моделях (без записи в БД) ===");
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
        console.log(`  proposal: status=${res.proposal.status}, title="${res.proposal.payload.title}", project="${res.proposal.payload.projectName}", due=${res.proposal.payload.dueDate}${res.proposal.payload.dueTime ? " " + res.proposal.payload.dueTime : ""}${res.proposal.payload.dateApproximate ? " (approx)" : ""}, priority=${res.proposal.payload.priority}`);
        if (res.proposal.payload.missingFields.length > 0) {
          console.log(`  missingFields: [${res.proposal.payload.missingFields.join(", ")}] | question: ${res.proposal.clarificationQuestion}`);
        }
        if (res.proposal.payload.warnings.length > 0) {
          console.log(`  warnings: ${res.proposal.payload.warnings.map((w) => w.message).join("; ")}`);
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
  console.log("\n=== 3. Сквозной прогон ValidationRun (OpenRouter DS_1017 / short bypass) -> CommandRun (OpenRouter), без записи в БД ===");

  const cases = [
    {
      label: "Короткий текст (<=100 симв., пропуск LLM ValidationRun)",
      rawInput: "эээ ну короче завтра в 16 00 надо созвониться с прорабом по смете электрики",
    },
    {
      label: "Длинный текст (>100 симв., OpenRouter DS_1017 ValidationRun)",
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
    console.log(`  command:    intent=${command.intent}, status=${command.proposal?.status}, project="${command.proposal?.payload.projectName}", title="${command.proposal?.payload.title}", due=${command.proposal?.payload.dueDate} ${command.proposal?.payload.dueTime ?? ""} (${commandMs}ms)`);
    console.log(`  warnings:   ${command.proposal?.payload.warnings.map((w) => w.message).join("; ") || "none"}`);
    console.log(`  stats:      ${JSON.stringify(command.pipelineStats)}`);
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
