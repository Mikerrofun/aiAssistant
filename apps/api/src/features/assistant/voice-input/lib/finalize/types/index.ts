import type { AssistantCostBreakdown, LlmUsageTotals } from "@/features/assistant/models/types";
import type { AutofixResult } from "../../autofix/types";
import type { ChangedRule, CleanupResult } from "../../cleaner/types";
import type { LlmEdit, SkippedEdit } from "../../../validation-run/llm-run/types";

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
  attemptedModels: string[];
  fallbackUsed: boolean;
  usageByModel: Record<string, LlmUsageTotals>;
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
  attemptedModels: string[];
  fallbackUsed: boolean;
  usageByModel: Record<string, LlmUsageTotals>;
};

export type BuildStatsInput = {
  rawText: string;
  cleanup: CleanupResult;
  autofix: AutofixResult;
  llm: BuildStatsLlmInput | null;
  textAfter: string;
};

export type FinalizeTranscriptInput = {
  outcome: "ok" | "empty_text";
  textBefore: string;
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string | null;
  costs: AssistantCostBreakdown;
  stats: PipelineStats;
};
