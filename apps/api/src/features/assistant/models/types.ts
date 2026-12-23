import type { ModelProviderId } from "./registry";

export type LlmUsage = {
  costUsd: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
};

export type LlmUsageTotals = LlmUsage & {
  requests: number;
};

export type AssistantStageCost = {
  providerId: ModelProviderId;
  modelId: string;
  costUsd: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  requests: number;
};

export type AssistantCostBreakdown = Record<string, AssistantStageCost>;
