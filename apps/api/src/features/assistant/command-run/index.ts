import { assistantContextRepository } from "@/entities/assistant-context/api/assistant-context.repository";
import { CONTEXT_WINDOW_LIMIT } from "@/entities/assistant-context/model/window";
import { projectsRepository } from "@/entities/project/api/projects.repository";
import { promptsRepository } from "@/entities/prompt/api/prompts.repository";
import { tasksRepository } from "@/entities/task/api/tasks.repository";
import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import { createLlmCallerForCase } from "@/integrations/llm/openai-compatible-llm";
import { ACTION_HANDLERS } from "./handlers/registry";
import {
  DEFAULT_TIMEZONE,
  ROUTER_LLM_OVERRIDES,
  TASK_CREATE_LLM_OVERRIDES,
} from "./model/config";
import type {
  ActionHandlerContext,
  CommandRunDeps,
  CommandRunInput,
  CommandRunResult,
} from "./model/types";
import { runRouter } from "./router";

export { buildCalendar, formatCalendarForPrompt } from "./lib/calendar";
export { extractJsonObject } from "./lib/json-extract";
export { validateTaskDraft, parseValidIsoDate, parseValidTime } from "./handlers/task-create/validate-draft";
export * from "./model/config";
export * from "./model/schemas";
export * from "./model/types";

export function defaultCommandRunDeps(): CommandRunDeps {
  return {
    prompts: promptsRepository,
    projects: projectsRepository,
    context: assistantContextRepository,
    tasks: tasksRepository,
    callRouterModel: createLlmCallerForCase("commandRouter", ROUTER_LLM_OVERRIDES),
    callTaskCreateModel: createLlmCallerForCase("taskCreate", TASK_CREATE_LLM_OVERRIDES),
  };
}

export async function runCommandRun(
  input: CommandRunInput,
  deps: CommandRunDeps = defaultCommandRunDeps(),
): Promise<CommandRunResult> {
  const now = input.now ?? new Date();
  const timezone = input.timezone ?? DEFAULT_TIMEZONE;

  const [projects, recentContext] = await Promise.all([
    deps.projects.listActiveForRouting(),
    input.contextTtlMinutes > 0
      ? deps.context.listRecentInContext(input.assistantId, {
          ttlMinutes: input.contextTtlMinutes,
          limit: CONTEXT_WINDOW_LIMIT,
          now,
        })
      : Promise.resolve([]),
  ]);

  const routerStep = await runRouter({
    textAfter: input.textAfter,
    projects,
    recentContext,
    prompts: deps.prompts,
    callModel: deps.callRouterModel,
  });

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
  };

  const retrieved = await handler.retrieve(handlerContext);

  if (input.onStageChange) {
    await input.onStageChange("proposing", { ...costs });
  }

  const proposed = await handler.propose(handlerContext, retrieved);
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
