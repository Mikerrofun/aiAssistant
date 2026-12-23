import { whisperStt } from "@/integrations/stt/whisper-stt";
import type { SttInput, SttTranscriptionResult, VoiceInputRequest } from "./types";

export async function transcribeVoiceInput(input: VoiceInputRequest): Promise<SttTranscriptionResult> {
  const stt = input.stt ?? whisperStt;
  return stt.transcribeAudio({
    audio: input.audio,
    mimeType: input.mimeType,
    durationMs: input.durationMs,
  } satisfies SttInput);
}
