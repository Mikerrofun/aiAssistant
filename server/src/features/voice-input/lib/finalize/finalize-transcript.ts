import type { FinalizationResult, LlmEdit } from "../../model/types";
import type { PipelineStats } from "./stats";

export function finalizeTranscript(input: {
  outcome: "ok" | "empty_text";
  textBefore: string;
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string | null;
  stats: PipelineStats;
}): FinalizationResult {
  return {
    outcome: input.outcome,
    textBefore: input.textBefore,
    textAfter: input.textAfter,
    llmDiff: input.llmDiff,
    promptVersion: input.promptVersion,
    stats: input.stats,
  };
}

export { hashTranscript } from "./hash";
