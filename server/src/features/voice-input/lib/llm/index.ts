import type { ChatMessage, LlmCallModel, LlmEdit } from "../../model/types";
import { checkResponse } from "./check-response";
import { buildRepairMessage } from "./repair-message";
import { DEFAULT_MAX_EDITS, DEFAULT_MAX_EDIT_LENGTH } from "./schema";

export type LlmCleanupConfig = {
  maxRepairAttempts: number;
  maxEdits: number;
  maxEditLength: number;
};

export type LlmCleanupResult = {
  status: "ok" | "reverted";
  edits: LlmEdit[] | null;
  attempts: number;
  repairUsed: boolean;
  errorCode: string | null;
  errors: string[];
  model: string | null;
};

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

export function getLlmCleanupConfig(): LlmCleanupConfig {
  return {
    maxRepairAttempts: parsePositiveIntEnv("LLM_MAX_REPAIR_ATTEMPTS", 3),
    maxEdits: parsePositiveIntEnv("LLM_MAX_EDITS", DEFAULT_MAX_EDITS),
    maxEditLength: parsePositiveIntEnv("LLM_MAX_EDIT_LENGTH", DEFAULT_MAX_EDIT_LENGTH),
  };
}

export async function runLlmCleanup(input: {
  text: string;
  promptText: string;
  callModel: LlmCallModel;
  config?: Partial<LlmCleanupConfig>;
}): Promise<LlmCleanupResult> {
  const defaults = getLlmCleanupConfig();
  const config: LlmCleanupConfig = { ...defaults, ...input.config };

  const messages: ChatMessage[] = [
    { role: "system", content: input.promptText },
    { role: "user", content: input.text },
  ];

  let lastErrors: string[] = [];
  let lastModel: string | null = null;

  for (let attempt = 1; attempt <= config.maxRepairAttempts; attempt++) {
    let rawContent: string;
    try {
      const response = await input.callModel({ messages });
      rawContent = response.rawContent;
      lastModel = response.model ?? null;
    } catch {
      return {
        status: "reverted",
        edits: null,
        attempts: attempt,
        repairUsed: attempt > 1,
        errorCode: "llm_unavailable",
        errors: [],
        model: lastModel,
      };
    }

    const checked = checkResponse(rawContent, input.text, {
      maxEdits: config.maxEdits,
      maxEditLength: config.maxEditLength,
    });

    if (checked.ok) {
      return {
        status: "ok",
        edits: checked.edits,
        attempts: attempt,
        repairUsed: attempt > 1,
        errorCode: null,
        errors: [],
        model: lastModel,
      };
    }

    lastErrors = checked.errors;
    if (attempt === config.maxRepairAttempts) break;

    messages.push({ role: "assistant", content: rawContent });
    messages.push({ role: "user", content: buildRepairMessage(checked.errors) });
  }

  return {
    status: "reverted",
    edits: null,
    attempts: config.maxRepairAttempts,
    repairUsed: true,
    errorCode: "llm_invalid_response",
    errors: lastErrors,
    model: lastModel,
  };
}
