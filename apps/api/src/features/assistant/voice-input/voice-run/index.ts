import { hasLetters } from "../lib/cleaner/helpers";
import { transcribeVoiceInput } from "../model/accept-voice-input";
import type { SttTranscriptionResult } from "../model/types";
import { runValidationRun } from "../validation-run";
import type { CompletedSpeechToTextStep, SpeechToTextStep, VoiceRunInput, VoiceRunResult } from "./types";
import { VoiceRunError } from "./types";

export { VoiceRunError };
export type { VoiceRunInput, VoiceRunResult } from "./types";

export async function runVoiceRun(input: VoiceRunInput): Promise<VoiceRunResult> {
  let rawText: string;
  let stt: SpeechToTextStep;

  if (input.source === "voice") {
    let sttResult: SttTranscriptionResult;
    try {
      sttResult = await transcribeVoiceInput({
        audio: input.audio,
        mimeType: input.mimeType,
        durationMs: input.durationMs,
        stt: input.stt,
      });
    } catch {
      throw new VoiceRunError("stt_failed");
    }

    rawText = sttResult.text;
    const completed: CompletedSpeechToTextStep = {
      status: "completed",
      transcript: rawText,
      modelId: sttResult.modelId,
      providerId: sttResult.providerId,
      routingProvider: sttResult.routingProvider,
      usage: sttResult.usage,
      requests: sttResult.requests,
      attemptedProviders: sttResult.attemptedProviders,
      errors: sttResult.errors,
    };
    stt = completed;

    // Runs before the hasLetters check so empty transcripts still persist text_before and STT cost.
    await input.observers?.onTranscript?.({ transcript: rawText, speechToText: completed });
  } else {
    rawText = input.text;
    stt = { status: "skipped", transcript: null };
  }

  if (!hasLetters(rawText)) {
    throw new VoiceRunError("empty_transcript", rawText);
  }

  const validationRun = await runValidationRun(rawText, input.deps, {
    skipLlmForShortCleanText: input.source === "text",
  });

  return {
    outcome: validationRun.outcome,
    source: input.source,
    rawText,
    textAfter: validationRun.textAfter,
    steps: { speechToText: stt, validationRun },
  };
}
