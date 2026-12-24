import type { AssistantCostBreakdown, PipelineStats } from "../models/types";
import type { AssistantRunHistoryItem } from "@/entities/assistant-run/model/types";
import { finalizeAssistantRun, persistSpeechToTextResult, persistValidationResult } from "./model/persist-run";
import {
  createProcessingRunOrThrow,
  createProcessingRunRecordOrThrow,
  getMainAssistantOrThrow,
  safeFailRun,
} from "./model/process-run";
import { ASSISTANT_RUN_SOURCE, ASSISTANT_RUN_STAGE } from "./model/config";
import type { AssistantRunResult } from "./model/types";
import { runVoiceRun, VoiceRunError } from "../voice-input/voice-run";
import type { VoiceRunInput, VoiceRunObservers, VoiceRunResult } from "../voice-input/voice-run/types";
import { hashTranscript } from "../voice-input/lib/finalize/finalize-transcript";
import { TranscriptPipelineError } from "../voice-input/validation-run";
import type { TextInputRequest, VoiceInputRequest } from "../voice-input/model/types";
import { AppError } from "@/shared/lib/errors";

export type AssistantRunInput =
  | { source: "voice"; input: VoiceInputRequest }
  | { source: "text"; input: TextInputRequest & { text: string } };

function toVoiceRunInput(input: AssistantRunInput, observers?: VoiceRunObservers): VoiceRunInput {
  if (input.source === "voice") {
    return {
      source: "voice",
      audio: input.input.audio,
      mimeType: input.input.mimeType,
      durationMs: input.input.durationMs,
      stt: input.input.stt,
      deps: input.input.deps,
      observers,
    };
  }

  return { source: "text", text: input.input.text, deps: input.input.deps };
}

function getPipelineStats(voiceRun: VoiceRunResult): PipelineStats | null {
  const stats: PipelineStats = { ...voiceRun.steps.validationRun.pipelineStats };
  const speechToText = voiceRun.steps.speechToText;
  if (speechToText.status === "completed" && speechToText.errors.length > 0) {
    stats.speechToText = speechToText.errors;
  }
  return Object.keys(stats).length > 0 ? stats : null;
}

async function executeAssistantRun(
  assistantId: string,
  runId: string,
  input: AssistantRunInput,
): Promise<AssistantRunResult> {
  const costs: AssistantCostBreakdown = {};
  const observers: VoiceRunObservers = {
    onTranscript: async (event) => {
      costs.speechToText = event.speechToText.usage.costUsd;
      await persistSpeechToTextResult(runId, {
        textBefore: event.transcript,
        costs: { ...costs },
      });
    },
  };

  let voiceRun: VoiceRunResult;
  try {
    voiceRun = await runVoiceRun(toVoiceRunInput(input, observers));
  } catch (error) {
    if (error instanceof VoiceRunError) {
      if (error.code === "stt_failed") {
        await safeFailRun(runId, "stt_failed");
        throw new AppError("stt_failed", 502, "Не удалось распознать, попробуйте ещё раз");
      }

      await safeFailRun(runId, "empty_transcript");
      throw new AppError("empty_transcript", 422, "Не удалось распознать речь");
    }

    if (error instanceof TranscriptPipelineError) {
      await safeFailRun(runId, error.pipelineCode);
      throw new AppError(error.pipelineCode, 500, "Сервис временно недоступен");
    }

    console.error("[assistant-run] pipeline failed:", error instanceof Error ? error.message : error);
    await safeFailRun(runId, "pipeline_failed");
    throw new AppError("pipeline_failed", 500, "Сервис временно недоступен");
  }

  const validationRun = voiceRun.steps.validationRun;
  const pipelineStats = getPipelineStats(voiceRun);

  if (validationRun.outcome === "empty_text") {
    await safeFailRun(runId, "empty_text");
    throw new AppError("empty_text", 422, "Не удалось распознать речь");
  }

  const runCosts: AssistantCostBreakdown = {
    ...costs,
    ...validationRun.costs,
  };

  // Validation text and LLM costs are saved before finalization so a failed final
  // transaction still leaves the completed pipeline result in the run row.
  try {
    await persistValidationResult(runId, {
      textAfter: validationRun.textAfter,
      llmDiff: validationRun.llmDiff,
      promptVersion: validationRun.promptVersion ?? "1",
      contentHash: hashTranscript(validationRun.textAfter),
      pipelineStats,
      costs: runCosts,
    });
  } catch (error) {
    console.error(
      "[assistant-run] failed to persist validation result:",
      error instanceof Error ? error.message : error,
    );
    await safeFailRun(runId, "save_failed");
    throw new AppError("save_failed", 500, "Сервис временно недоступен");
  }

  try {
    const { createdAt } = await finalizeAssistantRun({
      assistantId,
      runId,
      textAfter: validationRun.textAfter,
    });

    return {
      id: runId,
      status: "DONE",
      createdAt,
      source: voiceRun.source,
      textBefore: voiceRun.rawText,
      text: validationRun.textAfter,
      voiceRun,
      pipelineStats,
    };
  } catch (error) {
    console.error(
      "[assistant-run] failed to finalize run:",
      error instanceof Error ? error.message : error,
    );
    await safeFailRun(runId, "save_failed");
    throw new AppError("save_failed", 500, "Сервис временно недоступен");
  }
}

export async function runAssistantRun(input: AssistantRunInput): Promise<AssistantRunResult> {
  const assistant = await getMainAssistantOrThrow();
  const source = input.source === "voice" ? ASSISTANT_RUN_SOURCE.voice : ASSISTANT_RUN_SOURCE.text;
  const runId = await createProcessingRunOrThrow(assistant.id, {
    source,
    stage: input.source === "voice" ? ASSISTANT_RUN_STAGE.stt : ASSISTANT_RUN_STAGE.validation,
    textBefore: input.source === "text" ? input.input.text : null,
  });

  return executeAssistantRun(assistant.id, runId, input);
}

export async function enqueueAssistantRun(
  input: AssistantRunInput,
): Promise<AssistantRunHistoryItem> {
  const assistant = await getMainAssistantOrThrow();
  const source = input.source === "voice" ? ASSISTANT_RUN_SOURCE.voice : ASSISTANT_RUN_SOURCE.text;
  const stage = input.source === "voice" ? ASSISTANT_RUN_STAGE.stt : ASSISTANT_RUN_STAGE.validation;
  const run = await createProcessingRunRecordOrThrow(assistant.id, {
    source,
    stage,
    textBefore: input.source === "text" ? input.input.text : null,
  });

  void executeAssistantRun(assistant.id, run.id, input).catch((error) => {
    if (error instanceof AppError) return;
    console.error(
      "[assistant-run] background run failed:",
      error instanceof Error ? error.message : error,
    );
  });

  return {
    id: run.id,
    source: run.source,
    stage: run.stage,
    status: run.status,
    text: null,
    error: null,
    createdAt: run.createdAt,
  };
}

export type { AssistantRunResult } from "./model/types";
