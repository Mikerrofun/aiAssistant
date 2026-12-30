import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";

export type RunStatus = "PROCESSING" | "DONE" | "FAILED";

export type AssistantRunSource = "voice" | "text";
export type AssistantRunStage = "stt" | "validation" | "routing" | "proposing" | "saving" | "done";

export type AssistantRun = {
  id: string;
  assistantId: string;
  source: AssistantRunSource | null;
  stage: AssistantRunStage | null;
  promptVersion: string | null;
  status: RunStatus;
  textBefore: string | null;
  textAfter: string | null;
  llmDiff: { input: string; replace: string }[] | null;
  contentHash: string | null;
  error: string | null;
  pipelineStats: PipelineStats | null;
  costs: AssistantCostBreakdown;
  billedCostUsd?: string;
  createdAt: Date;
};

export type DoneRunSummary = {
  id: string;
  text: string;
  createdAt: Date;
};

export type AssistantRunHistoryItem = {
  id: string;
  source: AssistantRunSource | null;
  stage: AssistantRunStage | null;
  status: RunStatus;
  text: string | null;
  error: string | null;
  costs?: AssistantCostBreakdown;
  pendingActionId?: string | null;
  createdAt: Date;
};
