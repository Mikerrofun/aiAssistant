import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import type { FinalizationResult, LlmEdit } from "../../model/types";
import type { PipelineStats } from "./stats";

export function finalizeTranscript(input: {
  outcome: "ok" | "empty_text";
  textBefore: string;
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string | null;
  costs: AssistantCostBreakdown;
  stats: PipelineStats;
}): FinalizationResult {
  return {
    outcome: input.outcome,
    textBefore: input.textBefore,
    textAfter: input.textAfter,
    llmDiff: input.llmDiff,
    promptVersion: input.promptVersion,
    costs: input.costs,
    stats: input.stats,
  };
}

export { hashTranscript } from "./hash";
