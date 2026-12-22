import type { AutofixResult } from "../autofix";
import type { ChangedRule, CleanupResult } from "../cleaner";
import type { SkippedEdit } from "../diff/apply-edits";
import type { LlmEdit } from "../../model/types";

export type LlmPipelineStats = {
  status: "ok" | "partial" | "reverted";
  errorCode: string | null;
  model: string | null;
  attempts: number;
  repairUsed: boolean;
  errors: string[];
  promptName: string;
  promptVersion: string;
  editsReturned: number;
  applied: number;
  skipped: { inputPreview: string; reason: string }[];
  reasoningChars: number;
  usage: {
    costUsd: number | null;
    promptTokens: number | null;
    completionTokens: number | null;
    reasoningTokens: number | null;
    requests: number;
  };
};

export type PipelineStats = {
  version: 1;
  inputChars: number;
  outputChars: number;
  removedRatio: number;
  cleanup: { changedRules: ChangedRule[] };
  autofix: { passes: number; appliedRules: string[] };
  validation: AutofixResult["validation"];
  llm?: LlmPipelineStats;
};

export type BuildStatsLlmInput = {
  status: "ok" | "partial" | "reverted";
  errorCode: string | null;
  model: string | null;
  attempts: number;
  repairUsed: boolean;
  errors: string[];
  edits: LlmEdit[] | null;
  applied: number;
  skipped: SkippedEdit[];
  promptName: string;
  promptVersion: string;
  reasoningChars: number;
  usage: LlmPipelineStats["usage"];
};

export function buildStats(input: {
  rawText: string;
  cleanup: CleanupResult;
  autofix: AutofixResult;
  llm: BuildStatsLlmInput | null;
  textAfter: string;
}): PipelineStats {
  const inputChars = input.rawText.length;
  const outputChars = input.textAfter.length;
  const removedRatio = inputChars > 0 ? 1 - outputChars / inputChars : 0;

  const stats: PipelineStats = {
    version: 1,
    inputChars,
    outputChars,
    removedRatio,
    cleanup: { changedRules: input.cleanup.changedRules },
    autofix: { passes: input.autofix.passes, appliedRules: input.autofix.appliedRules },
    validation: input.autofix.validation,
  };

  if (input.llm) {
    stats.llm = {
      status: input.llm.status,
      errorCode: input.llm.errorCode,
      model: input.llm.model,
      attempts: input.llm.attempts,
      repairUsed: input.llm.repairUsed,
      errors: input.llm.errors.slice(0, 5).map((error) => error.slice(0, 200)),
      promptName: input.llm.promptName,
      promptVersion: input.llm.promptVersion,
      editsReturned: input.llm.edits?.length ?? 0,
      applied: input.llm.applied,
      skipped: input.llm.skipped.map((item) => ({
        inputPreview: item.inputPreview,
        reason: item.reason,
      })),
      reasoningChars: input.llm.reasoningChars,
      usage: input.llm.usage,
    };
  }

  return stats;
}
