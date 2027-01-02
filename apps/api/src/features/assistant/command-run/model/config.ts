import { DAY_BEFORE_TODAY_FALLBACK_HOURS } from "@/entities/reminder/model/config";
import {
  TASK_SEARCH_CANDIDATES_LIMIT,
  TASK_SEARCH_DUPLICATES_LIMIT,
  TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY,
} from "@/entities/task/model/config";
import type { LlmConfigOverrides } from "@/integrations/llm/config";

export const COMMAND_PROMPT_NAMES = {
  router: "assistant_router",
  handlersBase: "agent_handlers_base",
  taskCreate: "agent_task_create",
  reminderCreate: "agent_reminder_create",
  reminderRules: "agent_reminder_rules",
} as const;

export const PENDING_ACTION_TTL_HOURS = 12;
export const PENDING_ACTION_TTL_MS = PENDING_ACTION_TTL_HOURS * 60 * 60 * 1000;

export const CALENDAR_HORIZON_DAYS = 14;
export const DEFAULT_TIMEZONE = "Europe/Moscow";

export const SIMILAR_TASKS_LIMIT = TASK_SEARCH_DUPLICATES_LIMIT;
export const DUPLICATE_WARNING_MAX = 1;
// Single strict semantic similarity threshold (>= 0.8) for duplicate warning badge.
export const SIMILAR_TASK_MIN_SCORE = TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY;
export const NEAR_DATE_WINDOW_DAYS = 2;

export const REMINDER_CANDIDATES_LIMIT = TASK_SEARCH_CANDIDATES_LIMIT;
export const REMINDER_CLARIFICATION_CANDIDATES_MAX = 5;
export const REMINDER_DEFAULT_HOURS = DAY_BEFORE_TODAY_FALLBACK_HOURS;

export const COMMAND_JSON_MAX_ATTEMPTS = 2;

export const ROUTER_LLM_OVERRIDES: LlmConfigOverrides = {
  temperature: 0,
  maxTokens: 1024,
  ttftTimeoutMs: 15_000,
  idleTimeoutMs: 15_000,
  retryAttempts: 2,
  jsonMode: "json_object",
  reasoningEffort: "none",
};

export const TASK_CREATE_LLM_OVERRIDES: LlmConfigOverrides = {
  temperature: 0,
  maxTokens: 1536,
  ttftTimeoutMs: 15_000,
  idleTimeoutMs: 15_000,
  retryAttempts: 2,
  jsonMode: "json_object",
  reasoningEffort: "none",
};

export const REMINDER_CREATE_LLM_OVERRIDES: LlmConfigOverrides = {
  temperature: 0,
  maxTokens: 1024,
  ttftTimeoutMs: 15_000,
  idleTimeoutMs: 15_000,
  retryAttempts: 2,
  jsonMode: "json_object",
  reasoningEffort: "none",
};
