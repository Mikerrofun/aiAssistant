import type { LlmUsageTotals } from "@/features/assistant/models/types";
import { ConfigError } from "@/shared/lib/errors";
import {
  getLlmRunConfig,
  MIN_APPLIED_EDIT_RATIO,
} from "./config";
import { applyReplaceEdits } from "./lib/apply-edits";
import { checkResponse } from "./lib/check-response";
import { checkTranscriptGuard } from "./lib/guard";
import { buildRepairMessage } from "./lib/repair-message";
import type {
  ChatMessage,
  LlmEdit,
  RunLlmRunInput,
  SkippedEdit,
  LlmRunConfig,
  LlmRunResult,
} from "./types";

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

function mergeAttemptedModels(current: string[], next?: string[]): string[] {
  const merged = [...current];
  for (const model of next ?? []) {
    if (!merged.includes(model)) merged.push(model);
  }
  return merged;
}

function skippedEditErrors(edits: LlmEdit[], skipped: SkippedEdit[]): string[] {
  return skipped.map(({ index, reason }) => `edits[${index}]: правка не применена (${reason})`);
}

type MakeResultInput = {
  acceptedEdits: LlmEdit[];
  attempts: number;
  repairUsed: boolean;
  errorCode: string | null;
  errors: string[];
  model: string | null;
  usage: LlmUsageTotals;
  reasoningChars: number;
  attemptedModels: string[];
  fallbackUsed: boolean;
  usageByModel: Record<string, LlmUsageTotals>;
};

function makeResult(input: MakeResultInput): LlmRunResult {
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
    attemptedModels: input.attemptedModels,
    fallbackUsed: input.fallbackUsed,
    usageByModel: input.usageByModel,
  };
}

export async function runLlmRun(input: RunLlmRunInput): Promise<LlmRunResult> {
  const defaults = getLlmRunConfig();
  const config: LlmRunConfig = { ...defaults, ...input.config };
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
  let usageByModel: Record<string, LlmUsageTotals> = {};
  let attemptedModels: string[] = [];
  let fallbackUsed = false;
  let reasoningChars = 0;

  for (let attempt = 1; attempt <= config.maxRepairAttempts; attempt++) {
    let rawContent = "";
    try {
      const response = await input.callModel({ messages });
      rawContent = response.rawContent;
      lastModel = response.model ?? lastModel;
      attemptedModels = mergeAttemptedModels(attemptedModels, response.attemptedModels);
      if (response.model) {
        attemptedModels = mergeAttemptedModels(attemptedModels, [response.model]);
      }
      if (response.fallbackUsed || attemptedModels.length > 1) {
        fallbackUsed = true;
      }

      const responseUsage: LlmUsageTotals = {
        costUsd: response.usage?.costUsd ?? null,
        promptTokens: response.usage?.promptTokens ?? null,
        completionTokens: response.usage?.completionTokens ?? null,
        reasoningTokens: response.usage?.reasoningTokens ?? null,
        requests: 1,
      };
      usage = addUsage(usage, responseUsage);
      const usageModelKey = response.model ?? lastModel ?? "unknown";
      usageByModel = {
        ...usageByModel,
        [usageModelKey]: addUsage(usageByModel[usageModelKey] ?? emptyUsage(), responseUsage),
      };
      reasoningChars += response.reasoning?.length ?? 0;
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      return makeResult({
        acceptedEdits,
        attempts: attempt,
        repairUsed: attempt > 1,
        errorCode: "llm_unavailable",
        errors: lastErrors,
        model: lastModel,
        usage,
        reasoningChars,
        attemptedModels,
        fallbackUsed,
        usageByModel,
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
          attemptedModels,
          fallbackUsed,
          usageByModel,
        });
      }
      return makeResult({
        acceptedEdits,
        attempts: attempt,
        repairUsed: attempt > 1,
        errorCode: null,
        errors: [],
        model: lastModel,
        usage,
        reasoningChars,
        attemptedModels,
        fallbackUsed,
        usageByModel,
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
            attemptedModels,
            fallbackUsed,
            usageByModel,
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
    attemptedModels,
    fallbackUsed,
    usageByModel,
  });
}

export { checkTranscriptGuard } from "./lib/guard";
export * from "./config";
export * from "./types";
