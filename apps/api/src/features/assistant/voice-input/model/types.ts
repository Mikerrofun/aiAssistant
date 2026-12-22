import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import type { PipelineStats } from "../lib/finalize/types";
import type { LlmCallModel, LlmEdit } from "../transcript-step/types";

export { TranscriptPipelineError, type TranscriptPipelineErrorCode } from "@/shared/lib/errors";
export type { ChatMessage, LlmCallModel, LlmEdit, LlmModelResponse } from "../transcript-step/types";
export type { CleanupResult } from "../lib/cleaner/types";
export type { AutofixResult } from "../lib/autofix/types";

export type PromptLookup = {
  text: string;
  fileVersion: string;
};

export type FinalizationDeps = {
  prompts: {
    getByName(name: string): Promise<PromptLookup | null>;
  };
  callModel: LlmCallModel;
};

export type FinalizationResult = {
  outcome: "ok" | "empty_text";
  textBefore: string;
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string | null;
  costs: AssistantCostBreakdown;
  stats: PipelineStats;
};

export type SttInput = {
  audio: Buffer;
  mimeType: string;
};

export type SttAdapter = {
  transcribeAudio(input: SttInput): Promise<string>;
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
  deps?: FinalizationDeps;
};

export type TextInputRequest = {
  text: unknown;
  deps?: FinalizationDeps;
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

export type PersistRunInput = {
  assistantId: string;
  runId: string;
  textBefore: string;
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string;
  contentHash: string;
  pipelineStats: Record<string, unknown>;
  costs: AssistantCostBreakdown;
};

export type PersistRunResult = { createdAt: Date };
