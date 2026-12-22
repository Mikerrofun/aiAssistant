import { assistantsRepository } from "@/entities/assistant/api/assistants.repository";
import type { Assistant } from "@/entities/assistant/model/types";
import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";
import { promptsRepository } from "@/entities/prompt/api/prompts.repository";
import { claudeHubLlm } from "@/integrations/llm/openai-compatible-llm";
import { AppError } from "@/shared/lib/errors";
import { hashTranscript } from "../lib/finalize/finalize-transcript";
import { ASSISTANT_KEY } from "./config";
import { runFinalization } from "./orchestrator";
import { persistRun } from "./persist-run";
import { TranscriptPipelineError, type FinalizationDeps } from "./types";

export type AcceptedRun = {
  id: string;
  text: string;
  createdAt: Date;
};

export async function getMainAssistantOrThrow(): Promise<Assistant> {
  let assistant: Assistant | null;
  try {
    assistant = await assistantsRepository.getByKey(ASSISTANT_KEY);
  } catch {
    throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
  }
  if (!assistant) {
    throw new AppError("assistant_not_configured", 503, "Сервис временно недоступен");
  }
  return assistant;
}

export async function createProcessingRunOrThrow(assistantId: string): Promise<string> {
  try {
    const run = await assistantRunsRepository.createProcessing(assistantId);
    return run.id;
  } catch {
    throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
  }
}

export async function safeFailRun(
  runId: string,
  input: { error: string; textBefore?: string; pipelineStats?: Record<string, unknown> },
): Promise<void> {
  try {
    await assistantRunsRepository.failRun(runId, input);
  } catch {
    // Best-effort: a failed run record must not mask the original error.
  }
}

export function defaultFinalizationDeps(): FinalizationDeps {
  return {
    prompts: promptsRepository,
    callModel: claudeHubLlm,
  };
}

export async function finalizeAndPersist(input: {
  runId: string;
  assistantId: string;
  rawText: string;
  deps?: FinalizationDeps;
}): Promise<AcceptedRun> {
  let result;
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
