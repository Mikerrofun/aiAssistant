import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import type { LlmEdit } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import type { VoiceRunResult } from "@/features/assistant/voice-input/voice-run/types";

export type PersistSpeechToTextInput = {
  textBefore: string;
  costs: AssistantCostBreakdown;
};

export type PersistValidationResultInput = {
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string;
  contentHash: string;
  pipelineStats: PipelineStats | null;
  costs: AssistantCostBreakdown;
};

export type FinalizeAssistantRunInput = {
  assistantId: string;
  runId: string;
  textAfter: string;
};

export type PersistAssistantRunResult = { createdAt: Date };

export type AssistantRunResult = {
  id: string;
  status: "DONE";
  createdAt: Date;
  source: VoiceRunResult["source"];
  textBefore: string;
  text: string;
  voiceRun: VoiceRunResult;
  pipelineStats: PipelineStats | null;
};
