import type { AssistantCostBreakdown, LlmUsage } from "@/features/assistant/models/types";
import type { CleanupResult } from "../lib/cleaner";
import type { AutofixResult } from "../lib/autofix";
import type { PipelineStats } from "../lib/finalize/stats";

export { TranscriptPipelineError, type TranscriptPipelineErrorCode } from "@/shared/lib/errors";

export type LlmEdit = { input: string; replace: string };

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type LlmModelResponse = {
  rawContent: string;
  model?: string | null;
  reasoning?: string | null;
  usage?: LlmUsage;
};

export type LlmCallModel = (input: { messages: ChatMessage[] }) => Promise<LlmModelResponse>;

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

export type { CleanupResult, AutofixResult };
