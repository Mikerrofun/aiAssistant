export const MODEL_PROVIDERS = {
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    apiBaseUrlEnv: "OPENROUTER_BASE_URL",
    defaultApiBaseUrl: "https://openrouter.ai/api/v1",
    purpose: "Только транскрибация аудио",
  },
  claudehub: {
    id: "claudehub",
    name: "ClaudeHub",
    apiBaseUrlEnv: "CLAUDEHUB_BASE_URL",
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
  kind: "speech-to-text" | "language-model";
  purpose: string;
};

export const MODEL_CATALOG = {
  "openai/whisper-large-v3": {
    id: "openai/whisper-large-v3",
    name: "Whisper large v3",
    providerId: "openrouter",
    kind: "speech-to-text",
    purpose: "Распознавание аудио",
  },
  "deepseek-v4.1-flash": {
    id: "deepseek-v4.1-flash",
    name: "DeepSeek v4.1 Flash",
    providerId: "claudehub",
    kind: "language-model",
    purpose: "Очистка транскрипта",
  },
} as const satisfies Record<string, ModelDefinition>;

export type ModelCase = "transcriptStep";
export type ProfileCaseChain = { models: readonly ModelDefinition[] };

export const BASE_CASES: Record<ModelCase, ProfileCaseChain> = {
  transcriptStep: {
    models: [MODEL_CATALOG["deepseek-v4.1-flash"]],
  },
};

export function getPublicModelSettings() {
  return {
    providers: Object.values(MODEL_PROVIDERS).map(({ id, name, apiBaseUrlEnv, purpose }) => ({
      id,
      name,
      apiBaseUrl: resolveProviderBaseUrl(id) ?? "",
      apiBaseUrlEnv,
      purpose,
    })),
    models: Object.values(MODEL_CATALOG),
    cases: Object.entries(BASE_CASES).map(([name, profile]) => ({
      name,
      models: profile.models.map((model) => model.id),
    })),
    transcriptionModel: MODEL_CATALOG["openai/whisper-large-v3"].id,
  };
}
