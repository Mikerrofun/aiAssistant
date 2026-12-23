import type { ValidationRunDeps, ValidationRunResult } from "../validation-run/types";

export type VoiceRunErrorCode = "stt_failed" | "empty_transcript";

export class VoiceRunError extends Error {
  constructor(
    readonly code: VoiceRunErrorCode,
    readonly transcript?: string,
  ) {
    super(`Voice run failed: ${code}`);
    this.name = "VoiceRunError";
  }
}

export type VoiceRunInput =
  | {
      source: "voice";
      audio: Buffer;
      mimeType: string;
      stt?: { transcribeAudio(input: { audio: Buffer; mimeType: string }): Promise<string> };
      deps?: ValidationRunDeps;
    }
  | {
      source: "text";
      text: string;
      deps?: ValidationRunDeps;
    };

export type VoiceRunResult = {
  outcome: ValidationRunResult["outcome"];
  source: "voice" | "text";
  rawText: string;
  textAfter: string;
  steps: {
    speechToText: {
      status: "completed" | "skipped";
      transcript: string | null;
    };
    validationRun: ValidationRunResult;
  };
};
