import type { LlmConfigOverrides } from "@/integrations/llm/config";

export const COMMAND_PROMPT_NAMES = {
  router: "assistant_router",
  taskCreate: "agent_task_create",
} as const;

export const PENDING_ACTION_TTL_HOURS = 12;
export const PENDING_ACTION_TTL_MS = PENDING_ACTION_TTL_HOURS * 60 * 60 * 1000;

export const CALENDAR_HORIZON_DAYS = 14;
export const DEFAULT_TIMEZONE = "Europe/Moscow";

export const SIMILAR_TASKS_LIMIT = 5;
export const DUPLICATE_WARNING_MAX = 3;
export const SIMILAR_TASK_MIN_SCORE = 0.25;
export const NEAR_DATE_WINDOW_DAYS = 2;

export const COMMAND_JSON_MAX_ATTEMPTS = 2;

export const ROUTER_LLM_OVERRIDES: LlmConfigOverrides = {
  temperature: 0,
  maxTokens: 1024,
  jsonMode: "json_object",
  reasoningEffort: null,
};

export const TASK_CREATE_LLM_OVERRIDES: LlmConfigOverrides = {
  temperature: 0,
  maxTokens: 1536,
  jsonMode: "json_object",
  reasoningEffort: null,
};
