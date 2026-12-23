import type { SttAdapter, SttTranscriptionResult } from "../model/types";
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

export type CompletedSpeechToTextStep = {
  status: "completed";
  transcript: string;
  modelId: string;
  providerId: SttTranscriptionResult["providerId"];
  routingProvider: SttTranscriptionResult["routingProvider"];
  usage: SttTranscriptionResult["usage"];
  requests: number;
  attemptedProviders: SttTranscriptionResult["attemptedProviders"];
  errors: SttTranscriptionResult["errors"];
};

export type SpeechToTextStep =
  | CompletedSpeechToTextStep
  | { status: "skipped"; transcript: null };

export type VoiceTranscriptEvent = {
  transcript: string;
  speechToText: CompletedSpeechToTextStep;
};

export type VoiceTranscriptObserver = (event: VoiceTranscriptEvent) => Promise<void> | void;

export type VoiceRunObservers = {
  onTranscript?: VoiceTranscriptObserver;
};

export type VoiceRunInput =
  | {
      source: "voice";
      audio: Buffer;
      mimeType: string;
      durationMs?: number;
      stt?: SttAdapter;
      deps?: ValidationRunDeps;
      observers?: VoiceRunObservers;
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
    speechToText: SpeechToTextStep;
    validationRun: ValidationRunResult;
  };
};
