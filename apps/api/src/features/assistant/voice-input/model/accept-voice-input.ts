import { whisperStt } from "@/integrations/stt/whisper-stt";
import type { SttInput, VoiceInputRequest } from "./types";

export async function transcribeVoiceInput(input: VoiceInputRequest): Promise<string> {
  const stt = input.stt ?? whisperStt;
  return stt.transcribeAudio({ audio: input.audio, mimeType: input.mimeType } satisfies SttInput);
}
