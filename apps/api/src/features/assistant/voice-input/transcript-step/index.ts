import type { LlmUsageTotals } from "@/features/assistant/models/types";
import {
  getTranscriptStepConfig,
  MIN_APPLIED_EDIT_RATIO,
} from "./config";
import { applyReplaceEdits } from "./lib/apply-edits";
import { checkResponse } from "./lib/check-response";
import { checkTranscriptGuard } from "./lib/guard";
import { buildRepairMessage } from "./lib/repair-message";
import type {
  ChatMessage,
  LlmEdit,
  RunTranscriptStepInput,
  SkippedEdit,
  TranscriptStepConfig,
  TranscriptStepResult,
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

function skippedEditErrors(edits: LlmEdit[], skipped: SkippedEdit[]): string[] {
  return skipped.map(({ index, reason }) => `edits[${index}]: правка не применена (${reason})`);
}

function makeResult(input: {
  baseText: string;
  acceptedEdits: LlmEdit[];
  attempts: number;
  repairUsed: boolean;
  errorCode: string | null;
  errors: string[];
  model: string | null;
  usage: LlmUsageTotals;
  reasoningChars: number;
}): TranscriptStepResult {
  const applied = applyReplaceEdits(input.baseText, input.acceptedEdits);
  const hasAcceptedEdits = input.acceptedEdits.length > 0;

  return {
    status: input.errorCode === null ? "ok" : hasAcceptedEdits ? "partial" : "reverted",
    text: applied.text,
    edits: hasAcceptedEdits ? input.acceptedEdits : input.errorCode === null ? [] : null,
    applied: applied.applied,
    skipped: applied.skipped,
    attempts: input.attempts,
    repairUsed: input.repairUsed,
    errorCode: input.errorCode,
    errors: input.errors,
    model: input.model,
    usage: input.usage,
    reasoningChars: input.reasoningChars,
  };
}

export async function runTranscriptStep(input: RunTranscriptStepInput): Promise<TranscriptStepResult> {
  const defaults = getTranscriptStepConfig();
  const config: TranscriptStepConfig = { ...defaults, ...input.config };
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
      usage = addUsage(usage, {
        costUsd: response.usage?.costUsd ?? null,
        promptTokens: response.usage?.promptTokens ?? null,
        completionTokens: response.usage?.completionTokens ?? null,
        reasoningTokens: response.usage?.reasoningTokens ?? null,
        requests: 1,
      });
      reasoningChars += response.reasoning?.length ?? 0;
    } catch {
      return makeResult({
        baseText: input.text,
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
          baseText: input.text,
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
      return makeResult({
        baseText: input.text,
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
            baseText: input.text,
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
    baseText: input.text,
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

export { checkTranscriptGuard } from "./lib/guard";
export * from "./config";
export * from "./types";
