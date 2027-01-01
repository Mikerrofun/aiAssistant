import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectEnv } from "../../apps/api/src/shared/lib/load-env";
import {
  loadAgentHandlersBasePrompt,
  loadAgentReminderCreatePrompt,
  loadAgentReminderRulesPrompt,
} from "../../apps/api/src/shared/db/seed";
import type { ReminderRecord } from "../../apps/api/src/entities/reminder/model/types";
import { createLlmCallerForCase } from "../../apps/api/src/integrations/llm/openai-compatible-llm";
import { reminderCreateHandler } from "../../apps/api/src/features/assistant/command-run/handlers/reminder-create";
import {
  REMINDER_CREATE_LLM_OVERRIDES,
  type ActionHandlerContext,
  type CommandRunDeps,
  type ReminderCandidateTask,
} from "../../apps/api/src/features/assistant/command-run";

loadProjectEnv();

const HERE = dirname(fileURLToPath(import.meta.url));
const CASES_PATH = resolve(HERE, "cases.json");
const REPORTS_DIR = resolve(HERE, "reports");

type RawCandidate = Omit<ReminderCandidateTask, "existingReminder"> & {
  existingReminder: {
    id: string;
    kind: "DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM";
    remindAtIso: string;
    isApproximate: boolean;
  } | null;
};

type CaseExpectation = {
  status: "PENDING" | "NEEDS_CLARIFICATION";
  taskId: string | null;
  operation?: "create" | "replace";
  existingReminderId?: string;
  usedDefaultTime?: boolean;
  remindAtMsk?: string;
  isApproximate?: boolean;
  minCandidates?: number;
  maxCandidates?: number;
};

type ReminderCase = {
  id: string;
  title: string;
  textAfter: string;
  candidates: RawCandidate[];
  expect: CaseExpectation;
};

type CasesFile = {
  nowIso: string;
  timezone: string;
  note?: string;
  cases: ReminderCase[];
};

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

function hydrateCandidates(raw: RawCandidate[], now: Date): ReminderCandidateTask[] {
  return raw.map((item) => {
    const existingReminder: ReminderRecord | null = item.existingReminder
      ? {
          id: item.existingReminder.id,
          taskId: item.id,
          kind: item.existingReminder.kind,
          remindAt: new Date(item.existingReminder.remindAtIso),
          isApproximate: item.existingReminder.isApproximate,
          status: "PENDING",
          sentAt: null,
          createdAt: now,
        }
      : null;

    return {
      ...item,
      existingReminder,
    };
  });
}

const handlersBasePromptText = loadAgentHandlersBasePrompt();
const reminderCreatePromptText = loadAgentReminderCreatePrompt();
const reminderRulesPromptText = loadAgentReminderRulesPrompt();

function makeDeps(): CommandRunDeps {
  return {
    prompts: {
      getByName: async (name) => {
        if (name === "agent_handlers_base") return { text: handlersBasePromptText, fileVersion: "1" };
        if (name === "agent_reminder_create") return { text: reminderCreatePromptText, fileVersion: "1" };
        if (name === "agent_reminder_rules") return { text: reminderRulesPromptText, fileVersion: "1" };
        return null;
      },
    },
    projects: { listActiveForRouting: async () => [] },
    context: { listRecentInContext: async () => [] },
    tasks: { findSimilarActiveTasks: async () => [] },
    callRouterModel: async () => {
      throw new Error("Router must not be called in isolated reminder.create test");
    },
    callTaskCreateModel: async () => {
      throw new Error("TaskCreate must not be called in isolated reminder.create test");
    },
    callReminderCreateModel: createLlmCallerForCase(
      "reminderCreate",
      REMINDER_CREATE_LLM_OVERRIDES,
    ),
  };
}

function evaluate(params: {
  item: ReminderCase;
  proposal: ReturnType<typeof reminderCreateHandler.validateDraft>;
  timezone: string;
}): string[] {
  const { item, proposal, timezone } = params;
  const issues: string[] = [];
  const e = item.expect;

  if (proposal.actionType !== "reminder.create") {
    issues.push(`actionType: ожидали reminder.create, получили ${proposal.actionType}`);
    return issues;
  }

  const p = proposal.payload;
  if (proposal.status !== e.status) {
    issues.push(`status: ожидали ${e.status}, получили ${proposal.status}`);
  }
  if (p.taskId !== e.taskId) {
    issues.push(`taskId: ожидали ${e.taskId ?? "null"}, получили ${p.taskId ?? "null"}`);
  }
  if (e.operation && p.operation !== e.operation) {
    issues.push(`operation: ожидали ${e.operation}, получили ${p.operation}`);
  }
  if (e.existingReminderId && p.existingReminderId !== e.existingReminderId) {
    issues.push(
      `existingReminderId: ожидали ${e.existingReminderId}, получили ${p.existingReminderId ?? "null"}`,
    );
  }
  if (e.usedDefaultTime !== undefined && p.usedDefaultTime !== e.usedDefaultTime) {
    issues.push(`usedDefaultTime: ожидали ${e.usedDefaultTime}, получили ${p.usedDefaultTime}`);
  }
  if (e.remindAtMsk) {
    const actual = p.resolvedRemindAt
      ? formatZonedHm(new Date(p.resolvedRemindAt), timezone)
      : "null";
    if (actual !== e.remindAtMsk) {
      issues.push(`resolvedRemindAt (${timezone}): ожидали ${e.remindAtMsk}, получили ${actual}`);
    }
  }
  if (e.isApproximate !== undefined && p.isApproximate !== e.isApproximate) {
    issues.push(`isApproximate: ожидали ${e.isApproximate}, получили ${p.isApproximate}`);
  }
  if (e.minCandidates !== undefined && proposal.candidates.length < e.minCandidates) {
    issues.push(
      `candidates.length: ожидали >= ${e.minCandidates}, получили ${proposal.candidates.length}`,
    );
  }
  if (e.maxCandidates !== undefined && proposal.candidates.length > e.maxCandidates) {
    issues.push(
      `candidates.length: ожидали <= ${e.maxCandidates}, получили ${proposal.candidates.length}`,
    );
  }

  return issues;
}

async function main() {
  const casesFile = JSON.parse(readFileSync(CASES_PATH, "utf-8")) as CasesFile;
  const now = new Date(casesFile.nowIso);
  const timezone = casesFile.timezone;
  const deps = makeDeps();

  console.log("=== Reminder Create (ONLY handle) — live dry-run (без записи в БД) ===");
  console.log(`NOW: ${now.toISOString()} (${formatZonedHm(now, timezone)} ${timezone})`);
  console.log(`Кейсов: ${casesFile.cases.length}\n`);

  const reportLines: string[] = [
    "# Отчёт live dry-run: reminder.create (только ручка)",
    "",
    `- **NOW:** \`${now.toISOString()}\` (\`${formatZonedHm(now, timezone)} ${timezone}\`)`,
    `- **Кейсов:** ${casesFile.cases.length}`,
    "- **Скоуп:** только `reminderCreateHandler.propose` + `reminderCreateHandler.validateDraft` (без STT, ValidationRun, Router и записи в БД)",
    "",
  ];

  let passed = 0;
  let totalCostUsd = 0;

  for (const item of casesFile.cases) {
    const start = Date.now();
    try {
      const candidates = hydrateCandidates(item.candidates, now);
      const context: ActionHandlerContext = {
        textAfter: item.textAfter,
        router: {
          intent: "reminder.create",
          projectId: null,
          projectCandidates: [],
          searchKeywords: "",
        },
        projects: [],
        recentContext: [],
        now,
        timezone,
        deps,
        costs: {},
        prefetchedHandlersBasePrompt: { text: handlersBasePromptText, fileVersion: "1" },
        prefetchedReminderCreatePrompt: { text: reminderCreatePromptText, fileVersion: "1" },
        prefetchedReminderRulesPrompt: { text: reminderRulesPromptText, fileVersion: "1" },
      };

      const proposed = await reminderCreateHandler.propose(context, candidates);
      const proposal = reminderCreateHandler.validateDraft(context, candidates, proposed.draft);
      const issues = evaluate({ item, proposal, timezone });

      const ms = Date.now() - start;
      const cost = proposed.costUsd ?? 0;
      totalCostUsd += cost;
      const ok = issues.length === 0;
      if (ok) passed++;

      const tag = ok ? "PASS" : "WARN";
      const p = proposal.actionType === "reminder.create" ? proposal.payload : null;
      const remindStr = p?.resolvedRemindAt
        ? `${formatZonedHm(new Date(p.resolvedRemindAt), timezone)} ${timezone} (approx=${p.isApproximate}, default=${p.usedDefaultTime})`
        : "null";

      console.log(`[${tag}] ${item.id} — ${item.title} (${ms}ms, $${cost.toFixed(6)})`);
      console.log(`  textAfter: "${item.textAfter}"`);
      console.log(`  rawDraft:  ${JSON.stringify(proposed.draft)}`);
      console.log(
        `  proposal:  status=${proposal.status}, taskId=${p?.taskId ?? "null"}, op=${p?.operation}, existing=${p?.existingReminderId ?? "null"}, candidates=${proposal.candidates.length}`,
      );
      console.log(`  remindAt:  ${remindStr}`);
      console.log(`  summary:   ${proposal.assistantSummary}`);
      if (issues.length > 0) {
        console.log(`  ISSUES:    ${issues.join(" | ")}`);
      }
      console.log("");

      reportLines.push(
        `## [${tag}] ${item.id} — ${item.title}`,
        `- **Время / стоимость:** ${ms} мс / \`$${cost.toFixed(6)}\``,
        `- **Вход (` + "`textAfter`" + `):** ${item.textAfter}`,
        `- **Ответ LLM:** \`${JSON.stringify(proposed.draft)}\``,
        `- **Результат:** \`status=${proposal.status}\`, \`taskId=${p?.taskId ?? "null"}\`, \`operation=${p?.operation}\`, \`existingReminderId=${p?.existingReminderId ?? "null"}\`, \`candidates=${proposal.candidates.length}\``,
        `- **Время напоминания:** ${remindStr}`,
        `- **Summary:** ${proposal.assistantSummary}`,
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

  console.log(`Итого: ${passed}/${casesFile.cases.length} PASS | Суммарная стоимость: $${totalCostUsd.toFixed(6)}`);

  mkdirSync(REPORTS_DIR, { recursive: true });
  const reportPath = resolve(REPORTS_DIR, `reminder-create-${formatTimestampForFile(new Date())}.md`);
  reportLines.push(
    "---",
    `**Итого:** ${passed}/${casesFile.cases.length} PASS | **Суммарная стоимость:** \`$${totalCostUsd.toFixed(6)}\``,
  );
  writeFileSync(reportPath, reportLines.join("\n"), "utf-8");
  console.log(`Отчёт сохранён: ${reportPath}`);
}

main().catch((error) => {
  console.error("Dry-run failed:", error);
  process.exit(1);
});
