import type { LlmUsage } from "@/features/assistant/models/types";
import type { ModelProviderId, SttRoutingProviderId } from "@/features/assistant/models/registry";
import type { ValidationRunDeps } from "../validation-run/types";

export { TranscriptPipelineError, type TranscriptPipelineErrorCode } from "@/shared/lib/errors";
export type { ChatMessage, LlmCallModel, LlmEdit, LlmModelResponse } from "../validation-run/llm-run/types";
export type { CleanupResult } from "../lib/cleaner/types";
export type { AutofixResult } from "../lib/autofix/types";
export type { ValidationRunDeps } from "../validation-run/types";

export type SttInput = {
  audio: Buffer;
  mimeType: string;
  durationMs?: number;
};

export type SttUsage = LlmUsage & {
  durationSeconds: number | null;
};

export type SttTranscriptionResult = {
  text: string;
  modelId: string;
  providerId: ModelProviderId;
  routingProvider: SttRoutingProviderId | null;
  usage: SttUsage;
  requests: number;
  attemptedProviders: SttRoutingProviderId[];
  errors: string[];
};

export type SttAdapter = {
  transcribeAudio(input: SttInput): Promise<SttTranscriptionResult>;
};

export type AcceptedRun = {
  id: string;
  text: string;
  createdAt: Date;
};

export type VoiceInputRequest = {
  audio: Buffer;
  mimeType: string;
  durationMs?: number;
  stt?: SttAdapter;
  deps?: ValidationRunDeps;
};

export type TextInputRequest = {
  text: unknown;
  deps?: ValidationRunDeps;
};

export type InputValidationResult =
  | { ok: true; value: string }
  | { ok: false; code: string; message: string };

export type AudioMetaInput = {
  mimeType: string;
  size: number;
  durationMs?: number;
};

export type AudioMetaValidationResult =
  | { ok: true }
  | { ok: false; code: string; message: string };
