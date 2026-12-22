export type AssistantModelSettings = {
  providers: {
    id: string;
    name: string;
    apiBaseUrl: string;
    purpose: string;
  }[];
  models: {
    id: string;
    name: string;
    providerId: string;
    kind: "speech-to-text" | "language-model";
    purpose: string;
  }[];
  cases: {
    name: string;
    models: string[];
  }[];
  transcriptionModel: string;
};

export async function fetchAssistantModelSettings(): Promise<AssistantModelSettings> {
  const response = await fetch("/api/assistant/models", {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error("assistant_model_settings_unavailable");
  }

  return (await response.json()) as AssistantModelSettings;
}
