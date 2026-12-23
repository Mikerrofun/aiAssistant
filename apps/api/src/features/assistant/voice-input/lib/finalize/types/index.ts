import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import type { LlmEdit } from "../../../validation-run/llm-run/types";

export type FinalizeTranscriptInput = {
  outcome: "ok" | "empty_text";
  textBefore: string;
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string | null;
  costs: AssistantCostBreakdown;
  pipelineStats: PipelineStats;
};
