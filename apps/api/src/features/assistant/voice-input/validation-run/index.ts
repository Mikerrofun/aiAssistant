import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import { BASE_CASES, findModelById } from "@/features/assistant/models/registry";
import { promptsRepository } from "@/entities/prompt/api/prompts.repository";
import { claudeHubLlm } from "@/integrations/llm/openai-compatible-llm";
import { TranscriptPipelineError } from "@/shared/lib/errors";
import { runAutofix } from "../lib/autofix";
import { hasViolation } from "../lib/autofix/validate";
import { runCleanup } from "../lib/cleaner";
import { hasLetters } from "../lib/cleaner/helpers";
import { finalizeTranscript } from "../lib/finalize/finalize-transcript";
import { buildStats } from "../lib/finalize/stats";
import { PROMPT_NAMES } from "../model/config";
import { runDiffApply } from "./diff-apply";
import type { FinalizationResult, ValidationRunDeps, ValidationRunResult } from "./types";
import { runLlmRun } from "./llm-run";

export { TranscriptPipelineError };
export type {
  DiffApplyResult,
  FinalizationResult,
  PromptLookup,
  ValidationRunDeps,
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
        stats: buildStats({ rawText, cleanup: cleaner, autofix, llm: null, textAfter: autofix.text }),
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
  const llmStatus = llmUsable ? llmRun.status : "reverted";
  const llmErrorCode = !llmUsable
    ? llmRun.edits !== null
      ? "llm_emptied_text"
      : llmRun.errorCode
    : llmRun.errorCode;
  const primaryModel = BASE_CASES.transcriptStep.models[0];
  const respondedModel = findModelById(llmRun.model) ?? primaryModel;
  const costs: AssistantCostBreakdown = {
    validationRun: {
      providerId: respondedModel.providerId,
      modelId: llmRun.model ?? respondedModel.id,
      costUsd: llmRun.usage.costUsd,
      promptTokens: llmRun.usage.promptTokens,
      completionTokens: llmRun.usage.completionTokens,
      reasoningTokens: llmRun.usage.reasoningTokens,
      requests: llmRun.usage.requests,
      ...(Object.keys(llmRun.usageByModel).length > 0 ? { usageByModel: llmRun.usageByModel } : {}),
    },
  };

  return resultWithSteps(
    finalizeTranscript({
      outcome: hasLetters(textAfter) ? "ok" : "empty_text",
      textBefore: rawText,
      textAfter,
      llmDiff: diffApply.diff,
      promptVersion: prompt.fileVersion,
      stats: buildStats({
        rawText,
        cleanup: cleaner,
        autofix,
        llm: {
          status: llmStatus,
          errorCode: llmErrorCode,
          model: llmRun.model,
          attempts: llmRun.attempts,
          repairUsed: llmRun.repairUsed,
          errors: llmRun.errors,
          edits: llmRun.edits,
          applied: diffApply.applied,
          skipped: diffApply.skipped,
          promptName: PROMPT_NAMES.validationRun,
          promptVersion: prompt.fileVersion,
          reasoningChars: llmRun.reasoningChars,
          usage: llmRun.usage,
          attemptedModels: llmRun.attemptedModels,
          fallbackUsed: llmRun.fallbackUsed,
          usageByModel: llmRun.usageByModel,
        },
        textAfter,
      }),
      costs,
    }),
    { cleaner, autofix, llmRun, diffApply },
  );
}
