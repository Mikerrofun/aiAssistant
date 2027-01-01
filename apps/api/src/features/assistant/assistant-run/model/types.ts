import type { AssistantRunStage } from "@/entities/assistant-run/model/types";
import type { CommandIntent, CommandProposal } from "@/features/assistant/command-run/model/types";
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

export type PersistStageProgressInput = {
  stage: AssistantRunStage;
  costs: AssistantCostBreakdown;
  pipelineStats?: PipelineStats | null;
};

export type FinalizeAssistantRunInput = {
  assistantId: string;
  runId: string;
  textAfter: string;
  costs: AssistantCostBreakdown;
  pipelineStats: PipelineStats | null;
  intent: CommandIntent;
  projectId: string | null;
  proposal: CommandProposal | null;
  userContextMetadata?: Record<string, unknown>;
  assistantContextMetadata?: Record<string, unknown>;
};

export type PersistAssistantRunResult = {
  createdAt: Date;
  pendingActionId: string | null;
};

export type AssistantRunResult = {
  id: string;
  status: "DONE";
  createdAt: Date;
  source: VoiceRunResult["source"];
  textBefore: string;
  text: string;
  voiceRun: VoiceRunResult;
  pipelineStats: PipelineStats | null;
  pendingActionId?: string | null;
};
