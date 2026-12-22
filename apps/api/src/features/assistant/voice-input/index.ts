import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import { MODEL_CATALOG } from "@/features/assistant/models/registry";
import { AppError } from "@/shared/lib/errors";
import { runAutofix } from "./lib/autofix";
import { hasViolation } from "./lib/autofix/validate";
import { runCleanup } from "./lib/cleaner";
import { hasLetters } from "./lib/cleaner/helpers";
import { finalizeTranscript, hashTranscript } from "./lib/finalize/finalize-transcript";
import { buildStats } from "./lib/finalize/stats";
import { transcribeVoiceInput } from "./model/accept-voice-input";
import { validateTextInputOrThrow } from "./model/accept-text-input";
import { PROMPT_NAMES } from "./model/config";
import { createProcessingRunOrThrow, defaultFinalizationDeps, getMainAssistantOrThrow, safeFailRun } from "./model/process-run";
import { persistRun } from "./model/persist-run";
import type {
  AcceptedRun,
  FinalizationDeps,
  FinalizationResult,
  TextInputRequest,
  VoiceInputRequest,
} from "./model/types";
import { TranscriptPipelineError } from "./model/types";
import { runTranscriptStep } from "./transcript-step";

export async function acceptVoiceInput(input: VoiceInputRequest): Promise<AcceptedRun> {
  const assistant = await getMainAssistantOrThrow();
  const runId = await createProcessingRunOrThrow(assistant.id);

  let rawText: string;
  try {
    rawText = await transcribeVoiceInput(input);
  } catch {
    await safeFailRun(runId, { error: "stt_failed" });
    throw new AppError("stt_failed", 502, "Не удалось распознать, попробуйте ещё раз");
  }

  if (!hasLetters(rawText)) {
    await safeFailRun(runId, { textBefore: rawText, error: "empty_transcript" });
    throw new AppError("empty_transcript", 422, "Не удалось распознать речь");
  }

  return finalizeAndPersist({ runId, assistantId: assistant.id, rawText, deps: input.deps });
}

export async function acceptTextInput(input: TextInputRequest): Promise<AcceptedRun> {
  const rawText = validateTextInputOrThrow(input.text);
  const assistant = await getMainAssistantOrThrow();
  const runId = await createProcessingRunOrThrow(assistant.id);
  return finalizeAndPersist({ runId, assistantId: assistant.id, rawText, deps: input.deps });
}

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

  const transcriptStep = await runTranscriptStep({
    text: autofix.text,
    promptText: prompt.text,
    callModel: deps.callModel,
  });
  const usable = transcriptStep.edits !== null && hasLetters(transcriptStep.text);
  const textAfter = usable ? transcriptStep.text : autofix.text;
  const llmStatus = usable ? transcriptStep.status : "reverted";
  const llmErrorCode = !usable
    ? transcriptStep.edits !== null
      ? "llm_emptied_text"
      : transcriptStep.errorCode
    : transcriptStep.errorCode;
  const costs: AssistantCostBreakdown = {
    transcriptStep: {
      providerId: "claudehub",
      modelId: transcriptStep.model ?? MODEL_CATALOG["deepseek-v4.1-flash"].id,
      costUsd: transcriptStep.usage.costUsd,
      promptTokens: transcriptStep.usage.promptTokens,
      completionTokens: transcriptStep.usage.completionTokens,
      reasoningTokens: transcriptStep.usage.reasoningTokens,
      requests: transcriptStep.usage.requests,
    },
  };

  return finalizeTranscript({
    outcome: "ok",
    textBefore: rawText,
    textAfter,
    llmDiff: transcriptStep.edits,
    promptVersion: prompt.fileVersion,
    stats: buildStats({
      rawText,
      cleanup,
      autofix,
      llm: {
        status: llmStatus,
        errorCode: llmErrorCode,
        model: transcriptStep.model,
        attempts: transcriptStep.attempts,
        repairUsed: transcriptStep.repairUsed,
        errors: transcriptStep.errors,
        edits: transcriptStep.edits,
        applied: transcriptStep.applied,
        skipped: transcriptStep.skipped,
        promptName: PROMPT_NAMES.transcriptCleanup,
        promptVersion: prompt.fileVersion,
        reasoningChars: transcriptStep.reasoningChars,
        usage: transcriptStep.usage,
      },
      textAfter,
    }),
    costs,
  });
}

async function finalizeAndPersist(input: {
  runId: string;
  assistantId: string;
  rawText: string;
  deps?: FinalizationDeps;
}): Promise<AcceptedRun> {
  let result: FinalizationResult;
  try {
    result = await runFinalization(input.rawText, input.deps ?? defaultFinalizationDeps());
  } catch (error) {
    if (error instanceof TranscriptPipelineError) {
      await safeFailRun(input.runId, { error: "prompt_not_configured" });
      throw new AppError("prompt_not_configured", 500, "Сервис временно недоступен");
    }
    await safeFailRun(input.runId, { error: "pipeline_failed" });
    throw new AppError("pipeline_failed", 500, "Сервис временно недоступен");
  }

  if (result.outcome === "empty_text") {
    await safeFailRun(input.runId, {
      textBefore: input.rawText,
      error: "empty_text",
      pipelineStats: result.stats,
    });
    throw new AppError("empty_text", 422, "Не удалось распознать речь");
  }

  try {
    const { createdAt } = await persistRun({
      assistantId: input.assistantId,
      runId: input.runId,
      textBefore: input.rawText,
      textAfter: result.textAfter,
      llmDiff: result.llmDiff,
      promptVersion: result.promptVersion ?? "1",
      contentHash: hashTranscript(result.textAfter),
      pipelineStats: result.stats,
      costs: result.costs,
    });
    return { id: input.runId, text: result.textAfter, createdAt };
  } catch {
    await safeFailRun(input.runId, { error: "save_failed" });
    throw new AppError("save_failed", 500, "Сервис временно недоступен");
  }
}
