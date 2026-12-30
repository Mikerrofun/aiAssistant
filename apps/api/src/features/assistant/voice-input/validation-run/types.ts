import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import type { AutofixResult } from "../lib/autofix/types";
import type { CleanupResult } from "../lib/cleaner/types";
import type { LlmCallModel, LlmEdit, LlmRunResult, SkippedEdit } from "./llm-run/types";

export type PromptLookup = {
  text: string;
  fileVersion: string;
};

export type ValidationRunDeps = {
  prompts: {
    getByName(name: string): Promise<PromptLookup | null>;
  };
  callModel: LlmCallModel;
};

export type ValidationRunOptions = {
  skipLlmForShortCleanText?: boolean;
};

export type FinalizationResult = {
  outcome: "ok" | "empty_text";
  textBefore: string;
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string | null;
  costs: AssistantCostBreakdown;
  pipelineStats: PipelineStats;
};

export type DiffApplyResult = {
  outcome: "applied" | "unchanged" | "reverted";
  textBefore: string;
  candidateText: string;
  textAfter: string;
  diff: LlmEdit[] | null;
  applied: number;
  appliedEdits: LlmEdit[];
  skipped: SkippedEdit[];
};

export type ValidationRunResult = FinalizationResult & {
  steps: {
    cleaner: CleanupResult;
    autofix: AutofixResult;
    llmRun: LlmRunResult | null;
    diffApply: DiffApplyResult | null;
  };
};
