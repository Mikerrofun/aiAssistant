import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import { MODEL_CATALOG } from "@/features/assistant/models/registry";
import { runAutofix } from "../lib/autofix";
import { hasViolation } from "../lib/autofix/validate";
import { runCleanup } from "../lib/cleaner";
import { hasLetters } from "../lib/cleaner/helpers";
import { applyReplaceEdits } from "../lib/diff/apply-edits";
import { finalizeTranscript } from "../lib/finalize/finalize-transcript";
import { buildStats } from "../lib/finalize/stats";
import { runLlmCleanup } from "../lib/llm";
import { PROMPT_NAMES } from "./config";
import {
  TranscriptPipelineError,
  type FinalizationDeps,
  type FinalizationResult,
} from "./types";

export async function runFinalization(
  rawText: string,
  deps: FinalizationDeps,
): Promise<FinalizationResult> {
  const cleanup = runCleanup(rawText);
  const autofix = runAutofix(cleanup.text, rawText.length);

  if (hasViolation(autofix.validation, "V16")) {
    return finalizeTranscript({
      outcome: "empty_text",
      textBefore: rawText,
      textAfter: autofix.text,
      llmDiff: null,
      promptVersion: null,
      costs: {},
      stats: buildStats({ rawText, cleanup, autofix, llm: null, textAfter: autofix.text }),
    });
  }

  const prompt = await deps.prompts.getByName(PROMPT_NAMES.transcriptCleanup);
  if (!prompt) {
    throw new TranscriptPipelineError("prompt_not_configured");
  }

  const llm = await runLlmCleanup({
    text: autofix.text,
    promptText: prompt.text,
    callModel: deps.callModel,
  });

  const applied = llm.edits ? applyReplaceEdits(autofix.text, llm.edits) : null;
  const usable = applied !== null && hasLetters(applied.text);

  const textAfter = usable ? applied.text : autofix.text;
  const llmStatus = usable ? llm.status : "reverted";
  const llmErrorCode = !usable
    ? applied
      ? "llm_emptied_text"
      : llm.errorCode
    : llm.errorCode;
  const costs: AssistantCostBreakdown = {
    transcriptStep: {
      providerId: "claudehub",
      modelId: llm.model ?? MODEL_CATALOG["deepseek-v4.1-flash"].id,
      costUsd: llm.usage.costUsd,
      promptTokens: llm.usage.promptTokens,
      completionTokens: llm.usage.completionTokens,
      reasoningTokens: llm.usage.reasoningTokens,
      requests: llm.usage.requests,
    },
  };

  return finalizeTranscript({
    outcome: "ok",
    textBefore: rawText,
    textAfter,
    llmDiff: llm.edits ?? null,
    promptVersion: prompt.fileVersion,
    stats: buildStats({
      rawText,
      cleanup,
      autofix,
      llm: {
        status: llmStatus,
        errorCode: llmErrorCode,
        model: llm.model,
        attempts: llm.attempts,
        repairUsed: llm.repairUsed,
        errors: llm.errors,
        edits: llm.edits,
        applied: applied?.applied ?? 0,
        skipped: applied?.skipped ?? [],
        promptName: PROMPT_NAMES.transcriptCleanup,
        promptVersion: prompt.fileVersion,
        reasoningChars: llm.reasoningChars,
        usage: llm.usage,
      },
      textAfter,
    }),
    costs,
  });
}
