import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import type { LlmEdit } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import type { PipelineStats } from "@/features/assistant/voice-input/lib/finalize/types";
import type { VoiceRunResult } from "@/features/assistant/voice-input/voice-run/types";

export type PersistAssistantRunInput = {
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

export type PersistAssistantRunResult = { createdAt: Date };

export type AssistantRunResult = {
  id: string;
  status: "DONE";
  createdAt: Date;
  source: VoiceRunResult["source"];
  textBefore: string;
  text: string;
  voiceRun: VoiceRunResult;
  pipelineStats: PipelineStats & {
    inputSource: VoiceRunResult["source"];
    stages: { speechToText: "completed" | "skipped"; validationRun: "completed" };
  };
};
