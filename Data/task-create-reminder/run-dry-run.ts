import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectEnv } from "../../apps/api/src/shared/lib/load-env";
import {
  loadAgentHandlersBasePrompt,
  loadAgentReminderRulesPrompt,
  loadAgentTaskCreatePrompt,
  loadAssistantRouterPrompt,
  loadVoiceValidationPrompt,
} from "../../apps/api/src/shared/db/seed";
import type { ActiveProjectForRouting } from "../../apps/api/src/entities/project/model/types";
import { computeRemindAt } from "../../apps/api/src/entities/reminder/lib/compute-remind-at";
import type { ReminderDraft } from "../../apps/api/src/entities/reminder/model/types";
import type {
  FindSimilarTasksInput,
  SimilarActiveTask,
} from "../../apps/api/src/entities/task/model/types";
import {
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

const HERE = dirname(fileURLToPath(import.meta.url));
const CASES_PATH = resolve(HERE, "cases.json");
const REPORTS_DIR = resolve(HERE, "reports");

type CaseExpectation = {
  intent?: "task.create" | "unknown";
  status?: "PENDING" | "NEEDS_CLARIFICATION";
  dueDate?: string | null;
  dueTime?: string | null;
  expectDraftReminderNull?: boolean;
  shouldCreateReminder: boolean;
  reminderKinds?: Array<"DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM">;
  remindAtMsk?: string;
  isApproximate?: boolean;
};

type DryRunCase = {
  id: string;
  title: string;
  rawInput: string;
  expect: CaseExpectation;
};

type CasesFile = {
  nowIso: string;
  timezone: string;
  note?: string;
  cases: DryRunCase[];
};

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
      "Развитие агентства и продажи (воронка, переговоры, тендеры), стратегический маркетинг и консалтинг, клиентские проекты, управление подрядчиками, КП, презентации, портфолио, медиапланы, брендбуки, налоги, договоры и акты.",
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
    id: IDS.strateco,
    parentId: null,
    slug: "strateco",
    name: "STRATECO и импакт-компании",
    priority: "P1",
    lifecycle: "PERMANENT",
    description: "Коммерческий контур проектов STRATECO и импакт-инициатив.",
    roleSummary: "Ольга — соорганизатор и маркетинговый руководитель проектов.",
    rules: "Не смешивать коммерческий STRATECO с общественным комитетом и Extract.",
    profile: "STRATECO, отчёты, импакт-компании, премия «ПЕРВЫЙ», партнёры и спонсоры.",
  },
  {
    id: IDS.premiya,
    parentId: IDS.strateco,
    slug: null,
    name: "Премия «ПЕРВЫЙ»",
    priority: "P1",
    lifecycle: "TEMPORARY",
    description: "Подпроект премии «ПЕРВЫЙ» внутри STRATECO.",
    roleSummary: null,
    rules: null,
    profile: "Номинации, экспертный совет, церемония, заявки участников.",
  },
  {
    id: IDS.repair,
    parentId: null,
    slug: "repair",
    name: "Ремонт",
    priority: "P1",
    lifecycle: "TEMPORARY",
    description: "Временный проект по выполнению ремонтных работ в квартире.",
    roleSummary: "Ольга — заказчик.",
    rules: "Не объединять с «Дом и семья».",
    profile: "Подрядчики, материалы, плитка, смета, счета, электрика, приёмка работ.",
  },
  {
    id: IDS.homeFamily,
    parentId: null,
    slug: "home-family",
    name: "Дом и семья",
    priority: "P2",
    lifecycle: "SUPPORTING",
    description: "Повседневные бытовые и семейные дела.",
    roleSummary: "Ольга планирует и координирует личные и семейные задачи.",
    rules: "Не объединять с «Ремонт» и «Саморазвитие».",
    profile: "Домашнее хозяйство, покупки, продукты, семейные дела, дни рождения, поездки.",
  },
  {
    id: IDS.selfDev,
    parentId: null,
    slug: "self-development",
    name: "Саморазвитие и личная эффективность",
    priority: "P2",
    lifecycle: "SUPPORTING",
    description: "Здоровье, обучение, привычки.",
    roleSummary: "Ольга — владелец личных целей.",
    rules:
      "ОБЯЗАТЕЛЬНОЕ ПРАВИЛО БЕЗОПАСНОСТИ: напоминания о лекарствах и добавках — строго по схеме пользователя или врача.",
    profile: "Обучение, книги, спорт, сон, питание, лекарства и добавки.",
  },
  {
    id: IDS.olgaTitul,
    parentId: null,
    slug: "olga-titul",
    name: "Ольга Титул — партнёрские проекты",
    priority: "P3",
    lifecycle: "EXPLORATORY",
    description: "Предварительные партнёрские обсуждения.",
    roleSummary: "Ольга — приглашённый партнёр и эксперт.",
    rules: "Устные договорённости помечать как предварительные.",
    profile: "Ольга Титул, Союз «Демография», предварительные предложения.",
  },
];

const MOCK_ACTIVE_TASKS: Array<Omit<SimilarActiveTask, "score">> = [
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
      return { ...task, score: hits / tokens.length };
    })
    .filter((item) => item.score >= 0.55)
    .sort((a, b) => b.score - a.score)
    .slice(0, input.limit ?? 5);
}

function formatZonedHm(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}`;
}

function formatTimestampForFile(date: Date): string {
  return date.toISOString().replace("T", "_").replace(/:/g, "-").slice(0, 19);
}

function evaluateCase(params: {
  item: DryRunCase;
  intent: string;
  proposalStatus: string | null;
  dueDate: string | null;
  dueTime: string | null;
  draftReminder: ReminderDraft | null;
  computed: ReturnType<typeof computeRemindAt>;
  timezone: string;
}): string[] {
  const { item, intent, proposalStatus, dueDate, dueTime, draftReminder, computed, timezone } = params;
  const issues: string[] = [];
  const e = item.expect;

  if (e.intent && intent !== e.intent) {
    issues.push(`intent: ожидали ${e.intent}, получили ${intent}`);
  }
  if (e.status && proposalStatus !== e.status) {
    issues.push(`status: ожидали ${e.status}, получили ${proposalStatus ?? "null"}`);
  }
  if (e.dueDate !== undefined && dueDate !== e.dueDate) {
    issues.push(`dueDate: ожидали ${e.dueDate ?? "null"}, получили ${dueDate ?? "null"}`);
  }
  if (e.dueTime !== undefined && dueTime !== e.dueTime) {
    issues.push(`dueTime: ожидали ${e.dueTime ?? "null"}, получили ${dueTime ?? "null"}`);
  }
  if (e.expectDraftReminderNull && draftReminder !== null) {
    issues.push(`payload.reminder: ожидали null, получили ${JSON.stringify(draftReminder)}`);
  }
  if (e.reminderKinds && e.reminderKinds.length > 0) {
    if (!draftReminder) {
      issues.push(`payload.reminder.kind: ожидали один из [${e.reminderKinds.join(", ")}], получили null`);
    } else if (!e.reminderKinds.includes(draftReminder.kind as "DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM")) {
      issues.push(`payload.reminder.kind: ожидали [${e.reminderKinds.join(", ")}], получили ${draftReminder.kind}`);
    }
  }

  const created = computed !== null;
  if (created !== e.shouldCreateReminder) {
    issues.push(
      `reminders: ожидали ${e.shouldCreateReminder ? "1 запись" : "0 записей"}, получили ${created ? "1 запись" : "0 записей"}`,
    );
  }
  if (computed && e.remindAtMsk) {
    const actual = formatZonedHm(computed.remindAt, timezone);
    if (actual !== e.remindAtMsk) {
      issues.push(`remindAt (${timezone}): ожидали ${e.remindAtMsk}, получили ${actual}`);
    }
  }
  if (computed && e.isApproximate !== undefined && computed.isApproximate !== e.isApproximate) {
    issues.push(`isApproximate: ожидали ${e.isApproximate}, получили ${computed.isApproximate}`);
  }

  return issues;
}

const routerPromptText = loadAssistantRouterPrompt();
const handlersBasePromptText = loadAgentHandlersBasePrompt();
const taskCreatePromptText = loadAgentTaskCreatePrompt();
const reminderRulesPromptText = loadAgentReminderRulesPrompt();
const voiceValidationPromptText = loadVoiceValidationPrompt();

function makeLiveDeps(): CommandRunDeps {
  return {
    prompts: {
      getByName: async (name) => {
        if (name === "assistant_router") return { text: routerPromptText, fileVersion: "3" };
        if (name === "agent_handlers_base") return { text: handlersBasePromptText, fileVersion: "1" };
        if (name === "agent_task_create") return { text: taskCreatePromptText, fileVersion: "4" };
        if (name === "agent_reminder_rules") return { text: reminderRulesPromptText, fileVersion: "1" };
        return null;
      },
    },
    projects: {
      listActiveForRouting: async () => MOCK_PROJECTS,
    },
    context: {
      listRecentInContext: async () => [],
    },
    tasks: {
      findSimilarActiveTasks: async (input) => mockFindSimilarActiveTasks(input),
    },
    callRouterModel: createLlmCallerForCase("commandRouter", ROUTER_LLM_OVERRIDES),
    callTaskCreateModel: createLlmCallerForCase("taskCreate", TASK_CREATE_LLM_OVERRIDES),
  };
}

async function main() {
  const casesFile = JSON.parse(readFileSync(CASES_PATH, "utf-8")) as CasesFile;
  const now = new Date(casesFile.nowIso);
  const timezone = casesFile.timezone;
  const filterIds = new Set(process.argv.slice(2).map((arg) => arg.trim().toUpperCase()).filter(Boolean));
  const selectedCases =
    filterIds.size > 0
      ? casesFile.cases.filter((item) => filterIds.has(item.id.toUpperCase()))
      : casesFile.cases;

  if (selectedCases.length === 0) {
    console.error("Не найдено ни одного кейса по переданному фильтру.");
    process.exit(1);
  }

  console.log("=== Task Create + Reminder — live dry-run (без записи в БД) ===");
  console.log(`NOW: ${now.toISOString()} (${formatZonedHm(now, timezone)} ${timezone})`);
  console.log(`Кейсов: ${selectedCases.length}/${casesFile.cases.length}\n`);

  const reportLines: string[] = [
    "# Отчёт live dry-run: Task Create + Reminder",
    "",
    `- **NOW:** \`${now.toISOString()}\` (\`${formatZonedHm(now, timezone)} ${timezone}\`)`,
    `- **Кейсов:** ${selectedCases.length}`,
    "- **Запись в БД:** отключена (имитация `confirm()`)",
    "",
  ];

  let passed = 0;
  let totalCostUsd = 0;
  const deps = makeLiveDeps();

  for (const item of selectedCases) {
    const start = Date.now();
    try {
      const validation = await runValidationRun(item.rawInput, {
        prompts: {
          getByName: async (name) =>
            name === "voice_validation" ? { text: voiceValidationPromptText, fileVersion: "3" } : null,
        },
        callModel: claudeHubLlm,
      });

      const command = await runCommandRun(
        {
          assistantId: "dry-run-assistant",
          contextTtlMinutes: 180,
          textAfter: validation.textAfter,
          now,
          timezone,
        },
        deps,
      );

      const payload =
        command.proposal?.actionType === "task.create" ? command.proposal.payload : null;
      const draftReminder = (payload?.reminder ?? null) as ReminderDraft | null;
      const computed = payload
        ? computeRemindAt({
            draft: draftReminder,
            dueDate: payload.dueDate,
            dueTime: payload.dueTime,
            now,
            timezone,
          })
        : null;

      const issues = evaluateCase({
        item,
        intent: command.intent,
        proposalStatus: command.proposal?.status ?? null,
        dueDate: payload?.dueDate ?? null,
        dueTime: payload?.dueTime ?? null,
        draftReminder,
        computed,
        timezone,
      });

      const ms = Date.now() - start;
      const costValidation = validation.costs.validationRun ?? 0;
      const costRouter = command.costs.commandRouter ?? 0;
      const costTaskCreate = command.costs.taskCreate ?? 0;
      const caseCost = costValidation + costRouter + costTaskCreate;
      totalCostUsd += caseCost;

      const status = issues.length === 0 ? "PASS" : "WARN";
      if (issues.length === 0) passed++;

      const remindSummary = computed
        ? `1 строка → kind=${computed.kind}, remindAt=${formatZonedHm(computed.remindAt, timezone)} ${timezone} (${computed.remindAt.toISOString()}), isApproximate=${computed.isApproximate}`
        : draftReminder
          ? `0 строк (отфильтровано computeRemindAt: прошлое или нет dueTime для fallback)`
          : `0 строк (reminder=null)`;

      console.log(`[${status}] ${item.id} — ${item.title} (${ms}ms, $${caseCost.toFixed(6)})`);
      console.log(`  raw:       "${item.rawInput}"`);
      if (validation.textAfter !== item.rawInput) {
        console.log(`  textAfter: "${validation.textAfter}" (llmUsed=${validation.steps.llmRun !== null})`);
      }
      if (payload) {
        const proj = payload.parentProjectName
          ? `${payload.parentProjectName} / ${payload.projectName}`
          : payload.projectName;
        console.log(
          `  task:      status=${command.proposal?.status}, project="${proj}", title="${payload.title}", due=${payload.dueDate ?? "null"} ${payload.dueTime ?? ""}${payload.dateApproximate ? " (approx)" : ""}`.trimEnd(),
        );
        console.log(`  draftRem:  ${draftReminder ? JSON.stringify(draftReminder) : "null"}`);
        console.log(`  reminders: ${remindSummary}`);
      } else {
        console.log(`  proposal:  null (intent=${command.intent})`);
      }
      if (issues.length > 0) {
        console.log(`  ISSUES:    ${issues.join(" | ")}`);
      }
      console.log("");

      reportLines.push(
        `## [${status}] ${item.id} — ${item.title}`,
        `- **Время / стоимость:** ${ms} мс / \`$${caseCost.toFixed(6)}\` (validation \`$${costValidation.toFixed(6)}\`, router \`$${costRouter.toFixed(6)}\`, taskCreate \`$${costTaskCreate.toFixed(6)}\`)`,
        `- **Вход:** ${item.rawInput}`,
        `- **После ValidationRun:** ${validation.textAfter}`,
        `- **Router:** \`intent=${command.intent}\`, \`projectId=${command.router.projectId ?? "null"}\``,
        `- **Черновик задачи:** ${payload ? `\`status=${command.proposal?.status}\`, \`title="${payload.title}"\`, \`due=${payload.dueDate ?? "null"} ${payload.dueTime ?? ""}\`` : "`null`"}`,
        `- **Черновик reminder (` + "`pending_actions.payload`" + `):** \`${draftReminder ? JSON.stringify(draftReminder) : "null"}\``,
        `- **Имитация ` + "`confirm()` → `reminders`" + `:** ${remindSummary}`,
      );
      if (issues.length > 0) {
        reportLines.push(`- **Расхождения:** ${issues.join("; ")}`);
      }
      reportLines.push("");
    } catch (error) {
      const ms = Date.now() - start;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[ERROR] ${item.id} — ${item.title} (${ms}ms): ${message}\n`);
      reportLines.push(`## [ERROR] ${item.id} — ${item.title}`, `- **Ошибка:** \`${message}\``, "");
    }
  }

  console.log(`Итого: ${passed}/${selectedCases.length} PASS | Суммарная стоимость: $${totalCostUsd.toFixed(6)}`);

  mkdirSync(REPORTS_DIR, { recursive: true });
  const reportPath = resolve(REPORTS_DIR, `task-create-reminder-${formatTimestampForFile(new Date())}.md`);
  reportLines.push(
    "---",
    `**Итого:** ${passed}/${selectedCases.length} PASS | **Суммарная стоимость:** \`$${totalCostUsd.toFixed(6)}\``,
  );
  writeFileSync(reportPath, reportLines.join("\n"), "utf-8");
  console.log(`Отчёт сохранён: ${reportPath}`);
}

main().catch((error) => {
  console.error("Dry-run failed:", error);
  process.exit(1);
});
