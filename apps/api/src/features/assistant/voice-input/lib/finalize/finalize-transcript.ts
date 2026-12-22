import type { FinalizationResult } from "../../validation-run/types";
import type { FinalizeTranscriptInput } from "./types";

export function finalizeTranscript(input: FinalizeTranscriptInput): FinalizationResult {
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
