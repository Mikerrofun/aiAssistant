import { assistantContextRepository } from "@/entities/assistant-context/api/assistant-context.repository";
import { CONTEXT_WINDOW_LIMIT } from "@/entities/assistant-context/model/window";
import { projectsRepository } from "@/entities/project/api/projects.repository";
import { promptsRepository } from "@/entities/prompt/api/prompts.repository";
import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import { searchActiveTasks } from "@/entities/task/api/task-search.service";
import { tasksRepository } from "@/entities/task/api/tasks.repository";
import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import { createLlmCallerForCase } from "@/integrations/llm/openai-compatible-llm";
import { extractErrorMeta, recordError, runWithErrorContext } from "@/shared/lib/error-logger";
import { ACTION_HANDLERS } from "./handlers/registry";
import {
  COMMAND_PROMPT_NAMES,
  DEFAULT_TIMEZONE,
  REMINDER_CREATE_LLM_OVERRIDES,
  ROUTER_LLM_OVERRIDES,
  TASK_CREATE_LLM_OVERRIDES,
} from "./model/config";
import type {
  ActionHandlerContext,
  CommandRunDeps,
  CommandRunInput,
  CommandRunPrefetchedData,
  CommandRunResult,
} from "./model/types";
import { runRouter } from "./router";

export { buildCalendar, formatCalendarForPrompt } from "./lib/calendar";
export { buildCommandProposal, buildReminderCreateProposal, buildTaskCreateProposal } from "./lib/build-proposal";
export { extractJsonObject } from "./lib/json-extract";
export { formatProjectsForPrompt, formatRecentContextForPrompt } from "./lib/format-context";
export { formatLocalDateTime } from "./lib/format-local-time";
export {
  validateTaskDraft,
  revalidateManualTaskDraft,
  parseValidIsoDate,
  parseValidTime,
} from "./handlers/task-create/validate-draft";
export {
  validateReminderDraft,
  revalidateManualReminderDraft,
  resolveReminderDraftForExistingTask,
} from "./handlers/reminder-create/validate-draft";
export * from "./model/config";
export * from "./model/schemas";
export * from "./model/types";

export function defaultCommandRunDeps(): CommandRunDeps {
  return {
    prompts: promptsRepository,
    projects: projectsRepository,
    context: assistantContextRepository,
    tasks: tasksRepository,
    searchTasks: searchActiveTasks,
    reminders: remindersRepository,
    callRouterModel: createLlmCallerForCase("commandRouter", ROUTER_LLM_OVERRIDES),
    callTaskCreateModel: createLlmCallerForCase("taskCreate", TASK_CREATE_LLM_OVERRIDES),
    callReminderCreateModel: createLlmCallerForCase(
      "reminderCreate",
      REMINDER_CREATE_LLM_OVERRIDES,
    ),
  };
}

export async function prefetchCommandRunData(
  input: { assistantId: string; contextTtlMinutes: number; now?: Date },
  deps: CommandRunDeps = defaultCommandRunDeps(),
): Promise<CommandRunPrefetchedData> {
  const now = input.now ?? new Date();
  const [
    projects,
    recentContext,
    routerPrompt,
    handlersBasePrompt,
    taskCreatePrompt,
    reminderCreatePrompt,
    reminderRulesPrompt,
  ] = await Promise.all([
    deps.projects.listActiveForRouting(),
    input.contextTtlMinutes > 0
      ? deps.context.listRecentInContext(input.assistantId, {
          ttlMinutes: input.contextTtlMinutes,
          limit: CONTEXT_WINDOW_LIMIT,
          now,
        })
      : Promise.resolve([]),
    deps.prompts.getByName(COMMAND_PROMPT_NAMES.router),
    deps.prompts.getByName(COMMAND_PROMPT_NAMES.handlersBase),
    deps.prompts.getByName(COMMAND_PROMPT_NAMES.taskCreate),
    deps.prompts.getByName(COMMAND_PROMPT_NAMES.reminderCreate),
    deps.prompts.getByName(COMMAND_PROMPT_NAMES.reminderRules),
  ]);

  return {
    projects,
    recentContext,
    routerPrompt,
    handlersBasePrompt,
    taskCreatePrompt,
    reminderCreatePrompt,
    reminderRulesPrompt,
  };
}

export async function runCommandRun(
  input: CommandRunInput,
  deps: CommandRunDeps = defaultCommandRunDeps(),
): Promise<CommandRunResult> {
  const now = input.now ?? new Date();
  const timezone = input.timezone ?? DEFAULT_TIMEZONE;
  const prefetched = input.prefetched;

  const [projects, recentContext] = await Promise.all([
    prefetched?.projects !== undefined
      ? Promise.resolve(prefetched.projects)
      : deps.projects.listActiveForRouting(),
    prefetched?.recentContext !== undefined
      ? Promise.resolve(prefetched.recentContext)
      : input.contextTtlMinutes > 0
        ? deps.context.listRecentInContext(input.assistantId, {
            ttlMinutes: input.contextTtlMinutes,
            limit: CONTEXT_WINDOW_LIMIT,
            now,
          })
        : Promise.resolve([]),
  ]);

  const routerStep = await runWithErrorContext({ stage: "commandRouter" }, () =>
    runRouter({
      textAfter: input.textAfter,
      projects,
      recentContext,
      prompts: deps.prompts,
      callModel: deps.callRouterModel,
      prefetchedPrompt: prefetched?.routerPrompt,
    }),
  );

  const costs: AssistantCostBreakdown = {
    commandRouter: routerStep.costUsd,
  };
  const pipelineStats: PipelineStats =
    routerStep.errors.length > 0 ? { commandRouter: [...new Set(routerStep.errors)] } : {};

  if (routerStep.router.intent === "unknown") {
    return {
      outcome: "ignored",
      intent: "unknown",
      router: routerStep.router,
      proposal: null,
      costs,
      pipelineStats,
    };
  }

  const handler = ACTION_HANDLERS[routerStep.router.intent];
  const handlerContext: ActionHandlerContext = {
    textAfter: input.textAfter,
    router: routerStep.router,
    projects,
    recentContext,
    now,
    timezone,
    deps,
    costs,
    onStageChange: input.onStageChange,
    prefetchedHandlersBasePrompt: prefetched?.handlersBasePrompt,
    prefetchedTaskCreatePrompt: prefetched?.taskCreatePrompt,
    prefetchedReminderCreatePrompt: prefetched?.reminderCreatePrompt,
    prefetchedReminderRulesPrompt: prefetched?.reminderRulesPrompt,
  };

  const persistStage = input.onStageChange
    ? Promise.resolve(input.onStageChange("proposing", { ...costs })).catch((error) => {
        const meta = extractErrorMeta(error);
        console.warn("[command-run] failed to persist proposing stage:", meta.message);
        recordError({
          source: "command_run",
          stage: "proposing",
          code: meta.code,
          message: `failed to persist proposing stage: ${meta.message}`,
          severity: "warn",
          details: meta.details,
        });
      })
    : Promise.resolve();

  let retrieved: unknown;
  let proposed: Awaited<ReturnType<typeof handler.propose>>;

  if (handler.executionMode === "sequential") {
    // Sequential mode lets retrieve() (including lazy embedding backfill) supply candidates to propose().
    const [retrievedSequential] = await Promise.all([
      runWithErrorContext({ stage: handler.stageKey }, () => handler.retrieve(handlerContext)),
      persistStage,
    ]);
    retrieved = retrievedSequential;
    proposed = await runWithErrorContext({ stage: handler.stageKey }, () =>
      handler.propose(handlerContext, retrievedSequential),
    );
  } else {
    // Parallel mode overlaps duplicate retrieval with task.create LLM so DB lookups never delay the second call.
    [retrieved, proposed] = await Promise.all([
      runWithErrorContext({ stage: handler.stageKey }, () => handler.retrieve(handlerContext)),
      runWithErrorContext({ stage: handler.stageKey }, () => handler.propose(handlerContext, [])),
      persistStage,
    ]);
  }

  costs[handler.stageKey] = proposed.costUsd;
  if (proposed.errors.length > 0) {
    pipelineStats[handler.stageKey] = [...new Set(proposed.errors)];
  }

  const proposal = handler.validateDraft(handlerContext, retrieved, proposed.draft);

  return {
    outcome: "proposed",
    intent: routerStep.router.intent,
    router: routerStep.router,
    proposal,
    costs,
    pipelineStats,
  };
}
