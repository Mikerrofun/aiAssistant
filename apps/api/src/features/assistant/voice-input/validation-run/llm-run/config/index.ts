import type { LlmRunConfig } from "../types";

export const SKIP_LLM_VALIDATION_MAX_CHARS = 100;
export const MIN_APPLIED_EDIT_RATIO = 0.7;
export const MAX_TRANSCRIPT_LENGTH_DROP_RATIO = 0.3;
export const MAX_UNIQUE_NUMBER_DROP_RATIO = 0.12;
export const DEFAULT_MAX_REPAIR_ATTEMPTS = 3;
export const DEFAULT_MAX_EDITS = 200;
export const DEFAULT_MAX_EDIT_LENGTH = 2000;
export const DIFF_INPUT_PREVIEW_LENGTH = 80;

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

export function getLlmRunConfig(): LlmRunConfig {
  return {
    maxRepairAttempts: parsePositiveIntEnv("LLM_MAX_REPAIR_ATTEMPTS", DEFAULT_MAX_REPAIR_ATTEMPTS),
    maxEdits: parsePositiveIntEnv("LLM_MAX_EDITS", DEFAULT_MAX_EDITS),
    maxEditLength: parsePositiveIntEnv("LLM_MAX_EDIT_LENGTH", DEFAULT_MAX_EDIT_LENGTH),
  };
}
