import { assistantsRepository } from "@/entities/assistant/api/assistants.repository";
import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";
import type { Assistant } from "@/entities/assistant/model/types";
import type { AssistantRun, AssistantRunSource, AssistantRunStage } from "@/entities/assistant-run/model/types";
import { AppError } from "@/shared/lib/errors";
import { withDbRetry } from "@/shared/lib/retry";
import { ASSISTANT_KEY } from "./config";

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

export async function createProcessingRunRecordOrThrow(
  assistantId: string,
  input: { source: AssistantRunSource; stage: AssistantRunStage; textBefore: string | null },
): Promise<AssistantRun> {
  try {
    return await withDbRetry(() =>
      assistantRunsRepository.createProcessing({
        assistantId,
        source: input.source,
        stage: input.stage,
        textBefore: input.textBefore,
      }),
    );
  } catch {
    throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
  }
}

export async function createProcessingRunOrThrow(
  assistantId: string,
  input: { source: AssistantRunSource; stage: AssistantRunStage; textBefore: string | null },
): Promise<string> {
  const run = await createProcessingRunRecordOrThrow(assistantId, input);
  return run.id;
}

export async function safeFailRun(runId: string, error: string): Promise<void> {
  try {
    await withDbRetry(() => assistantRunsRepository.failRun(runId, { error }));
  } catch (writeError) {
    console.error(
      "[assistant-run] failed to persist FAILED status:",
      writeError instanceof Error ? writeError.message : "unknown error",
    );
  }
}
