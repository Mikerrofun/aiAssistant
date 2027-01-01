export type ProviderRoutingPreference = {
  order: readonly string[];
  allow_fallbacks: boolean;
};

export type LlmUsage = {
  costUsd: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
};

export type LlmUsageTotals = LlmUsage & {
  requests: number;
};

export type AssistantStageKey =
  | "speechToText"
  | "validationRun"
  | "commandRouter"
  | "taskCreate"
  | "reminderCreate";

export type AssistantCostBreakdown = Partial<Record<AssistantStageKey, number | null>>;

export type PipelineStats = Partial<Record<AssistantStageKey, string[]>>;
