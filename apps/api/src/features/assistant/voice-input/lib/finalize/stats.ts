import { PIPELINE_STATS_VERSION } from "./config";
import type { BuildStatsInput, BuildStatsLlmInput, PipelineStats } from "./types";

export type { BuildStatsLlmInput, LlmPipelineStats, PipelineStats } from "./types";

export function buildStats(input: BuildStatsInput): PipelineStats {
  const inputChars = input.rawText.length;
  const outputChars = input.textAfter.length;
  const removedRatio = inputChars > 0 ? 1 - outputChars / inputChars : 0;
  const validation = {
    ok: input.autofix.validation.ok,
    violations: input.autofix.validation.violations.map(
      ({ matches: _matches, matchesByRule: _matchesByRule, ...violation }) => violation,
    ),
  };

  const stats: PipelineStats = {
    version: PIPELINE_STATS_VERSION,
    inputChars,
    outputChars,
    removedRatio,
    cleanup: { changedRules: input.cleanup.changedRules },
    autofix: { passes: input.autofix.passes, appliedRules: input.autofix.appliedRules },
    validation,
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
      attemptedModels: input.llm.attemptedModels,
      fallbackUsed: input.llm.fallbackUsed,
      usageByModel: input.llm.usageByModel,
    };
  }

  return stats;
}
