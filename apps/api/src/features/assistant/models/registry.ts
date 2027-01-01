import type { ProviderRoutingPreference } from "./types";

export const MODEL_PROVIDERS = {
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    apiBaseUrlEnv: "OPENROUTER_BASE_URL",
    apiKeyEnv: "OPENROUTER_API_KEY",
    defaultApiBaseUrl: "https://openrouter.ai/api/v1",
    purpose: "Транскрибация аудио и LLM-этапы CommandRun",
  },
  claudehub: {
    id: "claudehub",
    name: "ClaudeHub",
    apiBaseUrlEnv: "CLAUDEHUB_BASE_URL",
    apiKeyEnv: "CLAUDEHUB_API_KEY",
    purpose: "LLM-этапы Assistant",
  },
} as const;

export type ModelProviderId = keyof typeof MODEL_PROVIDERS;

export function resolveProviderBaseUrl(providerId: ModelProviderId): string | null {
  const provider = MODEL_PROVIDERS[providerId];
  const envValue = process.env[provider.apiBaseUrlEnv]?.trim();
  const fallback = "defaultApiBaseUrl" in provider ? provider.defaultApiBaseUrl : "";
  const baseUrl = envValue || fallback;
  return baseUrl ? baseUrl.replace(/\/+$/, "") : null;
}

export type ModelDefinition = {
  id: string;
  name: string;
  providerId: ModelProviderId;
  kind: "speech-to-text" | "language-model" | "embedding";
  purpose: string;
  providerRouting?: ProviderRoutingPreference;
  // Mandatory-reasoning endpoints reject `reasoning: { enabled: false }` with HTTP 400;
  // when true, `"none"` degrades to `reasoning: { effort: "minimal" }`.
  mandatoryReasoning?: boolean;
};

export const MODEL_CATALOG = {
  "openai/whisper-large-v3": {
    id: "openai/whisper-large-v3",
    name: "Whisper large v3",
    providerId: "openrouter",
    kind: "speech-to-text",
    purpose: "Распознавание аудио",
  },
  "openai/whisper-large-v3-turbo": {
    id: "openai/whisper-large-v3-turbo",
    name: "Whisper large v3 turbo",
    providerId: "openrouter",
    kind: "speech-to-text",
    purpose: "Резервное распознавание аудио",
  },
  "deepseek-v4.1-flash-1017": {
    id: "deepseek-v4.1-flash-1017",
    name: "DeepSeek v4.1 Flash",
    providerId: "claudehub",
    kind: "language-model",
    purpose: "Очистка транскрипта",
  },
  "Qwen-3.8-Max": {
    id: "Qwen-3.8-Max",
    name: "Qwen 3.8 Max",
    providerId: "claudehub",
    kind: "language-model",
    purpose: "Резервная очистка транскрипта",
  },
  "kimi-k3.1-pro": {
    id: "kimi-k3.1-pro",
    name: "Kimi K3.1 Pro",
    providerId: "claudehub",
    kind: "language-model",
    purpose: "Резервная очистка транскрипта",
  },
  // allow_fallbacks: false keeps provider routing deterministic while app-level
  // chatCompletionWithFallback owns model-to-model failover across the chain.
  "deepseek/deepseek-v4.1-flash-1214": {
    id: "deepseek/deepseek-v4.1-flash-1214",
    name: "DeepSeek v4.1 Flash 1214",
    providerId: "openrouter",
    kind: "language-model",
    purpose: "Маршрутизация и подготовка задач",
    providerRouting: {
      order: ["anyscale", "modelrun/fp4"],
      allow_fallbacks: false,
    },
  },
  "deepseek/deepseek-v4.1-flash-1017": {
    id: "deepseek/deepseek-v4.1-flash-1017",
    name: "DeepSeek v4.1 Flash 1017",
    providerId: "openrouter",
    kind: "language-model",
    purpose: "Резервная маршрутизация и подготовка задач",
    providerRouting: {
      order: ["sail-research", "cohere"],
      allow_fallbacks: false,
    },
  },
  "z-ai/glm-5.3-flash": {
    id: "z-ai/glm-5.3-flash",
    name: "GLM 5.3 Flash",
    providerId: "openrouter",
    kind: "language-model",
    purpose: "Резервная маршрутизация и подготовка задач",
    providerRouting: {
      order: ["wafer/us", "pareto-inference/nvfp4"],
      allow_fallbacks: false,
    },
    mandatoryReasoning: true,
  },
  "qwen/qwen3-embedding-8b": {
    id: "qwen/qwen3-embedding-8b",
    name: "Qwen3 Embedding 8B",
    providerId: "openrouter",
    kind: "embedding",
    purpose: "Эмбеддинги задач и поисковых запросов (4096)",
  },
} as const satisfies Record<string, ModelDefinition>;

export function findModelById(id: string | null | undefined): ModelDefinition | null {
  if (!id) return null;
  return Object.values(MODEL_CATALOG).find((model) => model.id === id) ?? null;
}

export type ModelCase = "transcriptStep" | "commandRouter" | "taskCreate" | "reminderCreate";
export type ProfileCaseChain = { models: readonly ModelDefinition[] };

const COMMAND_RUN_MODELS: readonly ModelDefinition[] = [
  MODEL_CATALOG["deepseek/deepseek-v4.1-flash-1214"],
  MODEL_CATALOG["deepseek/deepseek-v4.1-flash-1017"],
  MODEL_CATALOG["z-ai/glm-5.3-flash"],
];

const TRANSCRIPT_STEP_MODELS: readonly ModelDefinition[] = [
  MODEL_CATALOG["deepseek/deepseek-v4.1-flash-1017"],
  MODEL_CATALOG["deepseek/deepseek-v4.1-flash-1214"],
  MODEL_CATALOG["z-ai/glm-5.3-flash"],
];

export const BASE_CASES: Record<ModelCase, ProfileCaseChain> = {
  transcriptStep: {
    models: TRANSCRIPT_STEP_MODELS,
  },
  commandRouter: {
    models: COMMAND_RUN_MODELS,
  },
  taskCreate: {
    models: COMMAND_RUN_MODELS,
  },
  reminderCreate: {
    models: COMMAND_RUN_MODELS,
  },
};

export const STT_ROUTING_PROVIDERS = {
  deepinfra: { slug: "deepinfra", name: "DeepInfra" },
  together: { slug: "together", name: "Together" },
} as const;

export type SttRoutingProviderId = keyof typeof STT_ROUTING_PROVIDERS;

export type SttRoutingCandidate = {
  model: ModelDefinition;
  provider: SttRoutingProviderId;
  attempts: number;
};

export const STT_CHAIN: readonly SttRoutingCandidate[] = [
  { model: MODEL_CATALOG["openai/whisper-large-v3"], provider: "deepinfra", attempts: 1 },
  { model: MODEL_CATALOG["openai/whisper-large-v3"], provider: "together", attempts: 1 },
  { model: MODEL_CATALOG["openai/whisper-large-v3-turbo"], provider: "deepinfra", attempts: 1 },
];

export function getPublicModelSettings() {
  return {
    providers: Object.values(MODEL_PROVIDERS).map(({ id, name, apiBaseUrlEnv, purpose }) => ({
      id,
      name,
      apiBaseUrl: resolveProviderBaseUrl(id) ?? "",
      apiBaseUrlEnv,
      purpose,
    })),
    models: Object.values(MODEL_CATALOG).map(({ id, name, providerId, kind, purpose }) => ({
      id,
      name,
      providerId,
      kind,
      purpose,
    })),
    cases: Object.entries(BASE_CASES).map(([name, profile]) => ({
      name,
      models: profile.models.map((model) => model.id),
    })),
    transcriptionModel: MODEL_CATALOG["openai/whisper-large-v3"].id,
  };
}
