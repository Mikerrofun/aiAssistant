import { hasLetters } from "../lib/cleaner/helpers";
import { transcribeVoiceInput } from "../model/accept-voice-input";
import { runValidationRun } from "../validation-run";
import type { VoiceRunInput, VoiceRunResult } from "./types";
import { VoiceRunError } from "./types";

export { VoiceRunError };
export type { VoiceRunInput, VoiceRunResult } from "./types";

export async function runVoiceRun(input: VoiceRunInput): Promise<VoiceRunResult> {
  let rawText: string;
  let stt: VoiceRunResult["steps"]["speechToText"];

  if (input.source === "voice") {
    try {
      rawText = await transcribeVoiceInput({
        audio: input.audio,
        mimeType: input.mimeType,
        stt: input.stt,
      });
    } catch {
      throw new VoiceRunError("stt_failed");
    }
    stt = { status: "completed", transcript: rawText };
  } else {
    rawText = input.text;
    stt = { status: "skipped", transcript: null };
  }

  if (!hasLetters(rawText)) {
    throw new VoiceRunError("empty_transcript", rawText);
  }

  const validationRun = await runValidationRun(rawText, input.deps);

  return {
    outcome: validationRun.outcome,
    source: input.source,
    rawText,
    textAfter: validationRun.textAfter,
    steps: { speechToText: stt, validationRun },
  };
}
