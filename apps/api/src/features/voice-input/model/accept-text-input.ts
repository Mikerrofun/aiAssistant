import { AppError } from "@/shared/lib/errors";
import { validateTextInput } from "./input-validation";
import {
  createProcessingRunOrThrow,
  finalizeAndPersist,
  getMainAssistantOrThrow,
  type AcceptedRun,
} from "./process-run";
import type { FinalizationDeps } from "./types";

export async function acceptTextInput(input: {
  text: unknown;
  deps?: FinalizationDeps;
}): Promise<AcceptedRun> {
  const validation = validateTextInput(input.text);
  if (!validation.ok) {
    throw new AppError(validation.code, 400, validation.message);
  }

  const assistant = await getMainAssistantOrThrow();
  const runId = await createProcessingRunOrThrow(assistant.id);

  return finalizeAndPersist({
    runId,
    assistantId: assistant.id,
    rawText: validation.value,
    deps: input.deps,
  });
}
