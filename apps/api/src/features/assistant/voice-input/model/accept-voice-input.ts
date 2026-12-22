import { whisperStt } from "@/integrations/stt/whisper-stt";
import { AppError } from "@/shared/lib/errors";
import { hasLetters } from "../lib/cleaner/helpers";
import {
  createProcessingRunOrThrow,
  finalizeAndPersist,
  getMainAssistantOrThrow,
  safeFailRun,
  type AcceptedRun,
} from "./process-run";
import type { FinalizationDeps, SttAdapter, SttInput } from "./types";

export async function acceptVoiceInput(input: {
  audio: Buffer;
  mimeType: string;
  durationMs?: number;
  stt?: SttAdapter;
  deps?: FinalizationDeps;
}): Promise<AcceptedRun> {
  const assistant = await getMainAssistantOrThrow();
  const runId = await createProcessingRunOrThrow(assistant.id);

  let rawText: string;
  try {
    const stt = input.stt ?? whisperStt;
    rawText = await stt.transcribeAudio({ audio: input.audio, mimeType: input.mimeType } satisfies SttInput);
  } catch {
    await safeFailRun(runId, { error: "stt_failed" });
    throw new AppError("stt_failed", 502, "Не удалось распознать, попробуйте ещё раз");
  }

  if (!hasLetters(rawText)) {
    await safeFailRun(runId, { textBefore: rawText, error: "empty_transcript" });
    throw new AppError("empty_transcript", 422, "Не удалось распознать речь");
  }

  return finalizeAndPersist({
    runId,
    assistantId: assistant.id,
    rawText,
    deps: input.deps,
  });
}
