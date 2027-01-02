import type { Assistant } from "@/entities/assistant/model/types";
import type { AssistantRunHistoryItem } from "@/entities/assistant-run/model/types";
import { userSettingsRepository } from "@/entities/user-settings/api/user-settings.repository";
import { prefetchCommandRunData, runCommandRun } from "../command-run";
import type { CommandRunDeps, CommandRunResult } from "../command-run/model/types";
import type { AssistantCostBreakdown, PipelineStats } from "../models/types";
import {
  finalizeAssistantRun,
  persistSpeechToTextResult,
  persistStageProgress,
  persistValidationResult,
} from "./model/persist-run";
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
import { extractErrorMeta, recordError, runWithErrorContext } from "@/shared/lib/error-logger";
import { AppError, CommandPipelineError, ConfigError } from "@/shared/lib/errors";

export type AssistantRunInput =
  | { source: "voice"; input: VoiceInputRequest; commandDeps?: CommandRunDeps }
  | { source: "text"; input: TextInputRequest & { text: string }; commandDeps?: CommandRunDeps };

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

function mergePipelineStats(
  base: PipelineStats | null,
  extra: PipelineStats,
): PipelineStats | null {
  const merged: PipelineStats = { ...(base ?? {}), ...extra };
  return Object.keys(merged).length > 0 ? merged : null;
}

function buildAssistantContextMetadata(commandRun: CommandRunResult): {
  projectId: string | null;
  userContextMetadata: Record<string, unknown>;
  assistantContextMetadata?: Record<string, unknown>;
} {
  const proposal = commandRun.proposal;
  const projectId = proposal?.payload.projectId ?? commandRun.router.projectId;

  if (!proposal) {
    return {
      projectId,
      userContextMetadata: {
        intent: commandRun.intent,
        projectId,
      },
    };
  }

  if (proposal.actionType === "reminder.create") {
    const metadata: Record<string, unknown> = {
      intent: commandRun.intent,
      actionType: proposal.actionType,
      status: proposal.status,
      projectId,
      taskId: proposal.payload.taskId,
      operation: proposal.payload.operation,
      ...(proposal.payload.existingReminderId
        ? { existingReminderId: proposal.payload.existingReminderId }
        : {}),
    };
    return {
      projectId,
      userContextMetadata: {
        intent: commandRun.intent,
        projectId,
        taskId: proposal.payload.taskId,
      },
      assistantContextMetadata: metadata,
    };
  }

  return {
    projectId,
    userContextMetadata: {
      intent: commandRun.intent,
      projectId,
    },
    assistantContextMetadata: {
      intent: commandRun.intent,
      actionType: proposal.actionType,
      status: proposal.status,
      projectId,
    },
  };
}

async function executeAssistantRun(
  assistant: Assistant,
  runId: string,
  input: AssistantRunInput,
): Promise<AssistantRunResult> {
  return runWithErrorContext({ runId }, async () => {
    const costs: AssistantCostBreakdown = {};
    // Prefetch read-only CommandRun data (timezone, projects, context, prompts)
    // concurrently with VoiceRun while keeping the VoiceStep -> CommandRun boundary intact.
    const commandPrefetchPromise = Promise.all([
      userSettingsRepository.getTimezone(),
      prefetchCommandRunData(
        {
          assistantId: assistant.id,
          contextTtlMinutes: assistant.contextTtlMinutes,
        },
        input.commandDeps,
      ),
    ]).catch((error) => {
      const meta = extractErrorMeta(error);
      recordError({
        source: "assistant_run",
        stage: "command_prefetch",
        code: meta.code,
        message: meta.message,
        severity: "warn",
        runId,
        details: meta.details,
      });
      return null;
    });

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
      const meta = extractErrorMeta(error);
      if (error instanceof VoiceRunError) {
        if (error.code === "stt_failed") {
          recordError({
            source: "assistant_run",
            stage: "speechToText",
            code: "stt_failed",
            message: meta.message,
            severity: "error",
            runId,
            details: meta.details,
          });
          await safeFailRun(runId, "stt_failed");
          throw new AppError("stt_failed", 502, "Не удалось распознать, попробуйте ещё раз");
        }

        recordError({
          source: "assistant_run",
          stage: "speechToText",
          code: "empty_transcript",
          message: meta.message,
          severity: "warn",
          runId,
          details: meta.details,
        });
        await safeFailRun(runId, "empty_transcript");
        throw new AppError("empty_transcript", 422, "Не удалось распознать речь");
      }

      if (error instanceof TranscriptPipelineError) {
        recordError({
          source: "assistant_run",
          stage: "validationRun",
          code: error.pipelineCode,
          message: meta.message,
          severity: "error",
          runId,
          details: meta.details,
        });
        await safeFailRun(runId, error.pipelineCode);
        throw new AppError(error.pipelineCode, 500, "Сервис временно недоступен");
      }

      console.error("[assistant-run] pipeline failed:", meta.message);
      recordError({
        source: "assistant_run",
        stage: "voiceRun",
        code: "pipeline_failed",
        message: meta.message,
        severity: "error",
        runId,
        details: meta.details,
      });
      await safeFailRun(runId, "pipeline_failed");
      throw new AppError("pipeline_failed", 500, "Сервис временно недоступен");
    }

    const validationRun = voiceRun.steps.validationRun;
    const validationPipelineStats = getPipelineStats(voiceRun);

    if (validationRun.outcome === "empty_text") {
      recordError({
        source: "assistant_run",
        stage: "validationRun",
        code: "empty_text",
        message: "Validation run produced empty text",
        severity: "warn",
        runId,
      });
      await safeFailRun(runId, "empty_text");
      throw new AppError("empty_text", 422, "Не удалось распознать речь");
    }

    const runCosts: AssistantCostBreakdown = {
      ...costs,
      ...validationRun.costs,
    };

    // Validation text and LLM costs are saved before CommandRun so a later failure
    // still leaves the cleaned transcript and earlier stage costs in the run row.
    try {
      await persistValidationResult(runId, {
        textAfter: validationRun.textAfter,
        llmDiff: validationRun.llmDiff,
        promptVersion: validationRun.promptVersion ?? "1",
        contentHash: hashTranscript(validationRun.textAfter),
        pipelineStats: validationPipelineStats,
        costs: runCosts,
      });
    } catch (error) {
      const meta = extractErrorMeta(error);
      console.error("[assistant-run] failed to persist validation result:", meta.message);
      recordError({
        source: "assistant_run",
        stage: "persist_validation",
        code: "save_failed",
        message: meta.message,
        severity: "error",
        runId,
        details: meta.details,
      });
      await safeFailRun(runId, "save_failed");
      throw new AppError("save_failed", 500, "Сервис временно недоступен");
    }

    let commandRun: CommandRunResult;
    try {
      const prefetchedTuple = await commandPrefetchPromise;
      const timezone = prefetchedTuple?.[0] ?? (await userSettingsRepository.getTimezone());
      const prefetched = prefetchedTuple?.[1];
      commandRun = await runCommandRun(
        {
          assistantId: assistant.id,
          contextTtlMinutes: assistant.contextTtlMinutes,
          textAfter: validationRun.textAfter,
          timezone,
          prefetched,
          onStageChange: async (stage, partialCosts) => {
            await persistStageProgress(runId, {
              stage,
              costs: { ...runCosts, ...partialCosts },
            });
          },
        },
        input.commandDeps,
      );
    } catch (error) {
      const meta = extractErrorMeta(error);
      if (error instanceof CommandPipelineError) {
        recordError({
          source: "assistant_run",
          stage: "commandRun",
          code: error.commandCode,
          message: meta.message,
          severity: "error",
          runId,
          details: meta.details,
        });
        await safeFailRun(runId, error.commandCode);
        throw new AppError(error.commandCode, 500, "Сервис временно недоступен");
      }
      if (error instanceof ConfigError) {
        recordError({
          source: "assistant_run",
          stage: "commandRun",
          code: "command_config_error",
          message: meta.message,
          severity: "error",
          runId,
          details: meta.details,
        });
        await safeFailRun(runId, "command_config_error");
        throw new AppError("command_config_error", 500, "Сервис временно недоступен");
      }

      console.error("[assistant-run] command run failed:", meta.message);
      recordError({
        source: "assistant_run",
        stage: "commandRun",
        code: "command_failed",
        message: meta.message,
        severity: "error",
        runId,
        details: meta.details,
      });
      await safeFailRun(runId, "command_failed");
      throw new AppError("command_failed", 500, "Сервис временно недоступен");
    }

    const finalCosts: AssistantCostBreakdown = {
      ...runCosts,
      ...commandRun.costs,
    };
    const finalPipelineStats = mergePipelineStats(validationPipelineStats, commandRun.pipelineStats);

    try {
      const contextMeta = buildAssistantContextMetadata(commandRun);
      const { createdAt, pendingActionId } = await finalizeAssistantRun({
        assistantId: assistant.id,
        runId,
        textAfter: validationRun.textAfter,
        costs: finalCosts,
        pipelineStats: finalPipelineStats,
        intent: commandRun.intent,
        projectId: contextMeta.projectId,
        proposal: commandRun.proposal,
        userContextMetadata: contextMeta.userContextMetadata,
        assistantContextMetadata: contextMeta.assistantContextMetadata,
      });

      return {
        id: runId,
        status: "DONE",
        createdAt,
        source: voiceRun.source,
        textBefore: voiceRun.rawText,
        text: validationRun.textAfter,
        voiceRun,
        pipelineStats: finalPipelineStats,
        pendingActionId,
      };
    } catch (error) {
      const meta = extractErrorMeta(error);
      console.error("[assistant-run] failed to finalize run:", meta.message);
      recordError({
        source: "assistant_run",
        stage: "finalize_run",
        code: "save_failed",
        message: meta.message,
        severity: "error",
        runId,
        details: meta.details,
      });
      await safeFailRun(runId, "save_failed");
      throw new AppError("save_failed", 500, "Сервис временно недоступен");
    }
  });
}

export async function runAssistantRun(input: AssistantRunInput): Promise<AssistantRunResult> {
  const assistant = await getMainAssistantOrThrow();
  const source = input.source === "voice" ? ASSISTANT_RUN_SOURCE.voice : ASSISTANT_RUN_SOURCE.text;
  const runId = await createProcessingRunOrThrow(assistant.id, {
    source,
    stage: input.source === "voice" ? ASSISTANT_RUN_STAGE.stt : ASSISTANT_RUN_STAGE.validation,
    textBefore: input.source === "text" ? input.input.text : null,
  });

  return executeAssistantRun(assistant, runId, input);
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

  void executeAssistantRun(assistant, run.id, input).catch((error) => {
    if (error instanceof AppError) return;
    const meta = extractErrorMeta(error);
    console.error("[assistant-run] background run failed:", meta.message);
    recordError({
      source: "assistant_run",
      stage: "background",
      code: meta.code,
      message: meta.message,
      severity: "error",
      runId: run.id,
      details: meta.details,
    });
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
