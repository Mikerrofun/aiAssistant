import { hasLetters } from "../lib/cleaner/helpers";
import { applyReplaceEdits } from "./llm-run/lib/apply-edits";
import type { DiffApplyResult } from "./types";
import type { LlmRunResult } from "./llm-run/types";

export function runDiffApply(text: string, llmRun: LlmRunResult): DiffApplyResult {
  if (llmRun.edits === null) {
    return {
      outcome: "reverted",
      textBefore: text,
      candidateText: text,
      textAfter: text,
      diff: null,
      applied: 0,
      appliedEdits: [],
      skipped: [],
    };
  }

  const applied = applyReplaceEdits(text, llmRun.edits);
  const usable = hasLetters(applied.text);

  return {
    outcome: !usable ? "reverted" : applied.applied > 0 ? "applied" : "unchanged",
    textBefore: text,
    candidateText: applied.text,
    textAfter: usable ? applied.text : text,
    diff: usable ? llmRun.edits : null,
    applied: usable ? applied.applied : 0,
    appliedEdits: usable ? applied.appliedEdits : [],
    skipped: applied.skipped,
  };
}
