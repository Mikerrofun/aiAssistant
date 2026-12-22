import type { LlmUsageTotals } from "@/features/assistant/models/types";
import { checkTranscriptGuard, MIN_APPLIED_EDIT_RATIO } from "@/features/assistant/voice-input/transcript-step";
import type { ChatMessage, LlmCallModel, LlmEdit } from "../../model/types";
import { applyReplaceEdits } from "../diff/apply-edits";
import { checkResponse } from "./check-response";
import { buildRepairMessage } from "./repair-message";
import { DEFAULT_MAX_EDITS, DEFAULT_MAX_EDIT_LENGTH } from "./schema";

export type LlmCleanupConfig = {
  maxRepairAttempts: number;
  maxEdits: number;
  maxEditLength: number;
};

export type LlmCleanupResult = {
  status: "ok" | "partial" | "reverted";
  edits: LlmEdit[] | null;
  attempts: number;
  repairUsed: boolean;
  errorCode: string | null;
  errors: string[];
  model: string | null;
  usage: LlmUsageTotals;
  reasoningChars: number;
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

function emptyUsage(): LlmUsageTotals {
  return {
    costUsd: null,
    promptTokens: null,
    completionTokens: null,
    reasoningTokens: null,
    requests: 0,
  };
}

function addUsage(current: LlmUsageTotals, next: LlmUsageTotals): LlmUsageTotals {
  const addNullable = (left: number | null, right: number | null) =>
    left === null && right === null ? null : (left ?? 0) + (right ?? 0);

  return {
    costUsd: addNullable(current.costUsd, next.costUsd),
    promptTokens: addNullable(current.promptTokens, next.promptTokens),
    completionTokens: addNullable(current.completionTokens, next.completionTokens),
    reasoningTokens: addNullable(current.reasoningTokens, next.reasoningTokens),
    requests: current.requests + next.requests,
  };
}

function responseUsage(response: Awaited<ReturnType<LlmCallModel>>): LlmUsageTotals {
  return {
    costUsd: response.usage?.costUsd ?? null,
    promptTokens: response.usage?.promptTokens ?? null,
    completionTokens: response.usage?.completionTokens ?? null,
    reasoningTokens: response.usage?.reasoningTokens ?? null,
    requests: 1,
  };
}

function skippedEditErrors(edits: LlmEdit[], skipped: { index: number; reason: string }[]): string[] {
  return skipped.map(({ index, reason }) => `edits[${index}]: правка не применена (${reason})`);
}

function makeResult(input: {
  acceptedEdits: LlmEdit[];
  attempts: number;
  repairUsed: boolean;
  errorCode: string | null;
  errors: string[];
  model: string | null;
  usage: LlmUsageTotals;
  reasoningChars: number;
}): LlmCleanupResult {
  const hasAcceptedEdits = input.acceptedEdits.length > 0;
  return {
    status: input.errorCode === null ? "ok" : hasAcceptedEdits ? "partial" : "reverted",
    edits: hasAcceptedEdits ? input.acceptedEdits : input.errorCode === null ? [] : null,
    attempts: input.attempts,
    repairUsed: input.repairUsed,
    errorCode: input.errorCode,
    errors: input.errors,
    model: input.model,
    usage: input.usage,
    reasoningChars: input.reasoningChars,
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

  let currentText = input.text;
  let acceptedEdits: LlmEdit[] = [];
  let pendingEdits: LlmEdit[] | undefined;
  let lastErrors: string[] = [];
  let lastModel: string | null = null;
  let hadPartialApplication = false;
  let lastFailureCode = "llm_invalid_response";
  let usage = emptyUsage();
  let reasoningChars = 0;

  for (let attempt = 1; attempt <= config.maxRepairAttempts; attempt++) {
    let rawContent = "";
    try {
      const response = await input.callModel({ messages });
      rawContent = response.rawContent;
      lastModel = response.model ?? lastModel;
      usage = addUsage(usage, responseUsage(response));
      reasoningChars += response.reasoning?.length ?? 0;
    } catch {
      return makeResult({
        acceptedEdits,
        attempts: attempt,
        repairUsed: attempt > 1,
        errorCode: "llm_unavailable",
        errors: lastErrors,
        model: lastModel,
        usage,
        reasoningChars,
      });
    }

    const checked = checkResponse(rawContent, currentText, {
      maxEdits: config.maxEdits,
      maxEditLength: config.maxEditLength,
    });

    if (!checked.ok) {
      lastErrors = checked.errors;
      pendingEdits = undefined;
      lastFailureCode = "llm_invalid_response";
    } else if (checked.edits.length === 0) {
      if (hadPartialApplication) {
        return makeResult({
          acceptedEdits,
          attempts: attempt,
          repairUsed: attempt > 1,
          errorCode: lastFailureCode,
          errors: lastErrors,
          model: lastModel,
          usage,
          reasoningChars,
        });
      }
      if (acceptedEdits.length === 0) {
        return makeResult({
          acceptedEdits,
          attempts: attempt,
          repairUsed: attempt > 1,
          errorCode: null,
          errors: [],
          model: lastModel,
          usage,
          reasoningChars,
        });
      }
      lastErrors = [];
      return makeResult({
        acceptedEdits,
        attempts: attempt,
        repairUsed: attempt > 1,
        errorCode: null,
        errors: [],
        model: lastModel,
        usage,
        reasoningChars,
      });
    } else {
      const applied = applyReplaceEdits(currentText, checked.edits);
      const safety = checkTranscriptGuard(input.text, applied.text);

      if (!safety.ok) {
        lastErrors = safety.errors;
        pendingEdits = checked.edits;
        hadPartialApplication = true;
        lastFailureCode = "llm_guard_rejected";
      } else {
        currentText = applied.text;
        acceptedEdits = [...acceptedEdits, ...applied.appliedEdits];
        const appliedRatio = applied.applied / checked.edits.length;

        if (appliedRatio > MIN_APPLIED_EDIT_RATIO) {
          return makeResult({
            acceptedEdits,
            attempts: attempt,
            repairUsed: attempt > 1,
            errorCode: null,
            errors: [],
            model: lastModel,
            usage,
            reasoningChars,
          });
        }

        hadPartialApplication = true;
        lastFailureCode = "llm_partial_edits";
        lastErrors = [
          `Применено ${applied.applied} из ${checked.edits.length} правок; нужно применить больше ${MIN_APPLIED_EDIT_RATIO * 100}%.`,
          ...skippedEditErrors(checked.edits, applied.skipped),
        ];
        pendingEdits = applied.skipped.map(({ index }) => checked.edits[index]).filter(Boolean);
      }
    }

    if (attempt < config.maxRepairAttempts) {
      messages.push({ role: "assistant", content: rawContent });
      messages.push({
        role: "user",
        content: buildRepairMessage({
          errors: lastErrors,
          currentText,
          rejectedEdits: pendingEdits,
        }),
      });
    }
  }

  return makeResult({
    acceptedEdits,
    attempts: config.maxRepairAttempts,
    repairUsed: config.maxRepairAttempts > 1,
    errorCode: acceptedEdits.length > 0 ? "llm_partial_edits" : lastFailureCode,
    errors: lastErrors,
    model: lastModel,
    usage,
    reasoningChars,
  });
}
