import {
  BASE_CASES,
  MODEL_CATALOG,
  MODEL_PROVIDERS,
  resolveProviderBaseUrl,
  type ModelDefinition,
  type ModelProviderId,
} from "@/features/assistant/models/registry";
import type { ProviderRoutingPreference } from "@/features/assistant/models/types";
import { ConfigError } from "./errors";

function requireProviderBaseUrl(providerId: ModelProviderId): string {
  const baseUrl = resolveProviderBaseUrl(providerId);
  if (!baseUrl) {
    throw new ConfigError(`Не задана переменная окружения ${MODEL_PROVIDERS[providerId].apiBaseUrlEnv}`);
  }
  return baseUrl;
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new ConfigError(`Не задана переменная окружения ${name}`);
  }
  return value;
}

function optionalNumber(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function getDatabaseUrl(): string {
  const value = requireEnv("DATABASE_URL");
  if (!/^postgres(?:ql)?:\/\//.test(value) || value.includes("[YOUR-PASSWORD]")) {
    throw new ConfigError("DATABASE_URL не является корректной строкой подключения Supabase");
  }
  return value;
}

export function getServerConfig() {
  const origins = (process.env.APP_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    port: optionalNumber("PORT", 4000),
    appOrigins: origins,
  };
}

export type SttConfig = {
  baseUrl: string;
  apiKey: string;
  language: string;
  timeoutMs: number;
};

export function getSttConfig(): SttConfig {
  return {
    baseUrl: requireProviderBaseUrl("openrouter"),
    apiKey: requireEnv("OPENROUTER_API_KEY"),
    language: process.env.STT_LANGUAGE?.trim() || "ru",
    timeoutMs: optionalNumber("STT_TIMEOUT_MS", 60_000),
  };
}

export type LlmConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  ttftTimeoutMs: number;
  idleTimeoutMs: number;
  retryAttempts: number;
  maxRepairAttempts: number;
  maxEdits: number;
  maxEditLength: number;
  costPerMillionTokensUsd: number;
  reasoningEffort: "none" | "minimal" | "low" | "medium" | "high" | null;
  mandatoryReasoning?: boolean;
  jsonMode: string | null;
  providerRouting?: ProviderRoutingPreference;
};

export type LlmConfigOverrides = Partial<
  Pick<
    LlmConfig,
    | "temperature"
    | "maxTokens"
    | "ttftTimeoutMs"
    | "idleTimeoutMs"
    | "retryAttempts"
    | "reasoningEffort"
    | "jsonMode"
  >
>;

export function getLlmConfigForModel(
  model: ModelDefinition,
  overrides?: LlmConfigOverrides,
): LlmConfig {
  const jsonMode = process.env.LLM_JSON_MODE?.trim();
  const requestedEffort = process.env.LLM_REASONING_EFFORT?.trim();
  const reasoningEfforts = ["none", "minimal", "low", "medium", "high"] as const;
  const reasoningEffort = reasoningEfforts.includes(requestedEffort as (typeof reasoningEfforts)[number])
    ? (requestedEffort as (typeof reasoningEfforts)[number])
    : "medium";

  const baseConfig: LlmConfig = {
    baseUrl: requireProviderBaseUrl(model.providerId),
    apiKey: requireEnv(MODEL_PROVIDERS[model.providerId].apiKeyEnv),
    model: model.id,
    temperature: optionalNumber("LLM_TEMPERATURE", 0),
    maxTokens: Math.max(1, Math.floor(optionalNumber("LLM_MAX_TOKENS", 4096))),
    ttftTimeoutMs: Math.max(1, Math.floor(optionalNumber("LLM_TTFT_TIMEOUT_MS", 15_000))),
    idleTimeoutMs: Math.max(1, Math.floor(optionalNumber("LLM_IDLE_TIMEOUT_MS", 15_000))),
    retryAttempts: Math.max(1, Math.floor(optionalNumber("LLM_RETRY_ATTEMPTS", 2))),
    maxRepairAttempts: Math.max(1, Math.floor(optionalNumber("LLM_MAX_REPAIR_ATTEMPTS", 3))),
    maxEdits: Math.max(1, Math.floor(optionalNumber("LLM_MAX_EDITS", 200))),
    maxEditLength: Math.max(1, Math.floor(optionalNumber("LLM_MAX_EDIT_LENGTH", 2000))),
    costPerMillionTokensUsd: Math.max(0, optionalNumber("LLM_COST_PER_MILLION_TOKENS_USD", 0.4)),
    reasoningEffort,
    ...(model.mandatoryReasoning ? { mandatoryReasoning: true } : {}),
    jsonMode: jsonMode === "" || jsonMode === "none" ? null : jsonMode || "json_object",
    ...(model.providerRouting ? { providerRouting: model.providerRouting } : {}),
  };

  if (!overrides) return baseConfig;

  return {
    ...baseConfig,
    ...(overrides.temperature !== undefined ? { temperature: overrides.temperature } : {}),
    ...(overrides.maxTokens !== undefined ? { maxTokens: overrides.maxTokens } : {}),
    ...(overrides.ttftTimeoutMs !== undefined ? { ttftTimeoutMs: overrides.ttftTimeoutMs } : {}),
    ...(overrides.idleTimeoutMs !== undefined ? { idleTimeoutMs: overrides.idleTimeoutMs } : {}),
    ...(overrides.retryAttempts !== undefined ? { retryAttempts: overrides.retryAttempts } : {}),
    ...(overrides.reasoningEffort !== undefined ? { reasoningEffort: overrides.reasoningEffort } : {}),
    ...(overrides.jsonMode !== undefined ? { jsonMode: overrides.jsonMode } : {}),
  };
}

export function getLlmConfig(): LlmConfig {
  return getLlmConfigForModel(BASE_CASES.transcriptStep.models[0]);
}

export type EmbeddingConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions: number;
  timeoutMs: number;
  retryAttempts: number;
};

export const TASK_EMBEDDING_DIMENSIONS = 4096;

export function getEmbeddingConfig(): EmbeddingConfig {
  return {
    baseUrl: requireProviderBaseUrl("openrouter"),
    // Dedicated key (exact env name with single "D") isolates embedding billing/limits from OPENROUTER_API_KEY.
    apiKey: requireEnv("OPENROUTER_EMBEDING_KEY"),
    model: MODEL_CATALOG["qwen/qwen3-embedding-8b"].id,
    dimensions: TASK_EMBEDDING_DIMENSIONS,
    timeoutMs: Math.max(1, Math.floor(optionalNumber("EMBEDDING_TIMEOUT_MS", 15_000))),
    retryAttempts: Math.max(1, Math.floor(optionalNumber("EMBEDDING_RETRY_ATTEMPTS", 2))),
  };
}
