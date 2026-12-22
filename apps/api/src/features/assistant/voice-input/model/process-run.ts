import { assistantsRepository } from "@/entities/assistant/api/assistants.repository";
import type { Assistant } from "@/entities/assistant/model/types";
import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";
import { promptsRepository } from "@/entities/prompt/api/prompts.repository";
import { claudeHubLlm } from "@/integrations/llm/openai-compatible-llm";
import { AppError } from "@/shared/lib/errors";
import { ASSISTANT_KEY } from "./config";
import type { FinalizationDeps } from "./types";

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
