export const MODEL_PROVIDERS = {
  groq: {
    id: "groq",
    name: "Groq",
    apiBaseUrl: "https://api.groq.com/openai/v1",
    purpose: "Только транскрибация аудио",
  },
  claudehub: {
    id: "claudehub",
    name: "ClaudeHub",
    apiBaseUrl: "https://api.claudehub.fun/v1",
    purpose: "LLM-этапы Assistant",
  },
} as const;

export type ModelProviderId = keyof typeof MODEL_PROVIDERS;

export type ModelDefinition = {
  id: string;
  name: string;
  providerId: ModelProviderId;
  kind: "speech-to-text" | "language-model";
  purpose: string;
};

export const MODEL_CATALOG = {
  "whisper-large-v3": {
    id: "whisper-large-v3",
    name: "Whisper large v3",
    providerId: "groq",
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
    providers: Object.values(MODEL_PROVIDERS).map(({ id, name, apiBaseUrl, purpose }) => ({
      id,
      name,
      apiBaseUrl,
      purpose,
    })),
    models: Object.values(MODEL_CATALOG),
    cases: Object.entries(BASE_CASES).map(([name, profile]) => ({
      name,
      models: profile.models.map((model) => model.id),
    })),
    transcriptionModel: MODEL_CATALOG["whisper-large-v3"].id,
  };
}
