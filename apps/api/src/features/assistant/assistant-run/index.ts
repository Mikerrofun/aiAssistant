import { persistAssistantRun } from "./model/persist-run";
import { createProcessingRunOrThrow, getMainAssistantOrThrow, safeFailRun } from "./model/process-run";
import type { AssistantRunResult } from "./model/types";
import { runVoiceRun, VoiceRunError } from "../voice-input/voice-run";
import type { VoiceRunInput, VoiceRunResult } from "../voice-input/voice-run/types";
import { hashTranscript } from "../voice-input/lib/finalize/finalize-transcript";
import { TranscriptPipelineError } from "../voice-input/validation-run";
import type { TextInputRequest, VoiceInputRequest } from "../voice-input/model/types";
import { AppError } from "@/shared/lib/errors";

export type AssistantRunInput =
  | { source: "voice"; input: VoiceInputRequest }
  | { source: "text"; input: TextInputRequest & { text: string } };

function toVoiceRunInput(input: AssistantRunInput): VoiceRunInput {
  if (input.source === "voice") {
    return {
      source: "voice",
      audio: input.input.audio,
      mimeType: input.input.mimeType,
      stt: input.input.stt,
      deps: input.input.deps,
    };
  }

  return { source: "text", text: input.input.text, deps: input.input.deps };
}

function getPipelineStats(voiceRun: VoiceRunResult): AssistantRunResult["pipelineStats"] {
  return {
    ...voiceRun.steps.validationRun.stats,
    inputSource: voiceRun.source,
    stages: {
      speechToText: voiceRun.steps.speechToText.status,
      validationRun: "completed",
    },
  };
}

export async function runAssistantRun(input: AssistantRunInput): Promise<AssistantRunResult> {
  const assistant = await getMainAssistantOrThrow();
  const runId = await createProcessingRunOrThrow(assistant.id);

  let voiceRun: VoiceRunResult;
  try {
    voiceRun = await runVoiceRun(toVoiceRunInput(input));
  } catch (error) {
    if (error instanceof VoiceRunError) {
      if (error.code === "stt_failed") {
        await safeFailRun(runId, { error: error.code });
        throw new AppError("stt_failed", 502, "Не удалось распознать, попробуйте ещё раз");
      }

      await safeFailRun(runId, { error: error.code, textBefore: error.transcript });
      throw new AppError("empty_transcript", 422, "Не удалось распознать речь");
    }

    if (error instanceof TranscriptPipelineError) {
      await safeFailRun(runId, { error: error.pipelineCode });
      throw new AppError("prompt_not_configured", 500, "Сервис временно недоступен");
    }

    await safeFailRun(runId, { error: "pipeline_failed" });
    throw new AppError("pipeline_failed", 500, "Сервис временно недоступен");
  }

  const validationRun = voiceRun.steps.validationRun;
  const pipelineStats = getPipelineStats(voiceRun);

  if (validationRun.outcome === "empty_text") {
    await safeFailRun(runId, {
      textBefore: voiceRun.rawText,
      error: "empty_text",
      pipelineStats,
    });
    throw new AppError("empty_text", 422, "Не удалось распознать речь");
  }

  try {
    const { createdAt } = await persistAssistantRun({
      assistantId: assistant.id,
      runId,
      textBefore: voiceRun.rawText,
      textAfter: validationRun.textAfter,
      llmDiff: validationRun.llmDiff,
      promptVersion: validationRun.promptVersion ?? "1",
      contentHash: hashTranscript(validationRun.textAfter),
      pipelineStats,
      costs: validationRun.costs,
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
  } catch {
    await safeFailRun(runId, { error: "save_failed" });
    throw new AppError("save_failed", 500, "Сервис временно недоступен");
  }
}

export type { AssistantRunResult } from "./model/types";
