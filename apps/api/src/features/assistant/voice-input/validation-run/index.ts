import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import { promptsRepository } from "@/entities/prompt/api/prompts.repository";
import { claudeHubLlm } from "@/integrations/llm/openai-compatible-llm";
import { recordError } from "@/shared/lib/error-logger";
import { TranscriptPipelineError } from "@/shared/lib/errors";
import { runAutofix } from "../lib/autofix";
import { hasViolation } from "../lib/autofix/validate";
import { runCleanup } from "../lib/cleaner";
import { hasLetters } from "../lib/cleaner/helpers";
import { finalizeTranscript } from "../lib/finalize/finalize-transcript";
import { PROMPT_NAMES } from "../model/config";
import { runDiffApply } from "./diff-apply";
import type {
  FinalizationResult,
  ValidationRunDeps,
  ValidationRunOptions,
  ValidationRunResult,
} from "./types";
import { runLlmRun, SKIP_LLM_VALIDATION_MAX_CHARS } from "./llm-run";

export { TranscriptPipelineError };
export type {
  DiffApplyResult,
  FinalizationResult,
  PromptLookup,
  ValidationRunDeps,
  ValidationRunOptions,
  ValidationRunResult,
} from "./types";

export function defaultValidationRunDeps(): ValidationRunDeps {
  return { prompts: promptsRepository, callModel: claudeHubLlm };
}

function resultWithSteps(
  result: FinalizationResult,
  steps: ValidationRunResult["steps"],
): ValidationRunResult {
  return { ...result, steps };
}

export async function runValidationRun(
  rawText: string,
  deps: ValidationRunDeps = defaultValidationRunDeps(),
  options: ValidationRunOptions = {},
): Promise<ValidationRunResult> {
  const cleaner = runCleanup(rawText);
  const autofix = runAutofix(cleaner.text, rawText.length);

  if (hasViolation(autofix.validation, "V16")) {
    return resultWithSteps(
      finalizeTranscript({
        outcome: "empty_text",
        textBefore: rawText,
        textAfter: autofix.text,
        llmDiff: null,
        promptVersion: null,
        costs: {},
        pipelineStats: {},
      }),
      { cleaner, autofix, llmRun: null, diffApply: null },
    );
  }

  // Only short typed text inputs skip the LLM editor; voice transcripts always
  // run LLM validation so phonetic STT slips (e.g. "завтракать" -> "завтра") get fixed.
  if (
    options.skipLlmForShortCleanText === true &&
    autofix.validation.ok &&
    autofix.text.length <= SKIP_LLM_VALIDATION_MAX_CHARS
  ) {
    return resultWithSteps(
      finalizeTranscript({
        outcome: hasLetters(autofix.text) ? "ok" : "empty_text",
        textBefore: rawText,
        textAfter: autofix.text,
        llmDiff: null,
        promptVersion: null,
        costs: {},
        pipelineStats: {},
      }),
      { cleaner, autofix, llmRun: null, diffApply: null },
    );
  }

  const prompt = await deps.prompts.getByName(PROMPT_NAMES.validationRun);
  if (!prompt) {
    throw new TranscriptPipelineError("prompt_not_configured");
  }

  const llmRun = await runLlmRun({
    text: autofix.text,
    promptText: prompt.text,
    callModel: deps.callModel,
  });
  const diffApply = runDiffApply(autofix.text, llmRun);
  const textAfter = diffApply.textAfter;
  const llmUsable = diffApply.outcome !== "reverted";
  const llmErrorCode = !llmUsable
    ? llmRun.edits !== null
      ? "llm_emptied_text"
      : llmRun.errorCode
    : llmRun.errorCode;

  const costs: AssistantCostBreakdown = {
    validationRun: llmRun.usage.costUsd,
  };
  const errors = [...(llmErrorCode ? [llmErrorCode] : []), ...llmRun.errors];
  const uniqueErrors = [...new Set(errors)];
  for (const errCode of uniqueErrors) {
    recordError({
      source: "validation_run",
      stage: "validationRun",
      code: errCode,
      message: `validationRun reported ${errCode}`,
      severity: "warn",
      details: {
        diffOutcome: diffApply.outcome,
      },
    });
  }
  const pipelineStats: PipelineStats =
    uniqueErrors.length > 0 ? { validationRun: uniqueErrors } : {};

  return resultWithSteps(
    finalizeTranscript({
      outcome: hasLetters(textAfter) ? "ok" : "empty_text",
      textBefore: rawText,
      textAfter,
      llmDiff: diffApply.diff,
      promptVersion: prompt.fileVersion,
      costs,
      pipelineStats,
    }),
    { cleaner, autofix, llmRun, diffApply },
  );
}
