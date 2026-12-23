"use client";

import { Mic, Sparkles } from "lucide-react";
import useSWR from "swr";
import { fetchAssistantModelSettings } from "@/features/assistant-models/lib/api";
import type { AssistantModelSettings } from "@/features/assistant-models/lib/api";
import { Card } from "@/shared/ui/card";

const CASE_LABELS: Record<string, string> = {
  transcriptStep: "Этап обработки транскрипта",
};

function ModelSettingsContent({ settings }: { settings: AssistantModelSettings }) {
  return (
    <Card className="flex flex-col gap-4 p-4">
      {settings.providers.map((provider, index) => {
        const providerModels = settings.models.filter((model) => model.providerId === provider.id);
        const Icon = provider.id === "openrouter" ? Mic : Sparkles;

        return (
          <section
            key={provider.id}
            aria-labelledby={`model-provider-${provider.id}`}
            className={index > 0 ? "border-t border-border pt-4" : undefined}
          >
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 id={`model-provider-${provider.id}`} className="font-semibold text-foreground">
                  {provider.name}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{provider.purpose}</p>
                <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                  {provider.apiBaseUrl}
                </p>
              </div>
            </div>

            <ul className="mt-4 flex flex-col gap-3">
              {providerModels.map((model) => {
                const activeCases = settings.cases
                  .filter((item) => item.models.includes(model.id))
                  .map((item) => CASE_LABELS[item.name] ?? item.name);
                const modelUse = model.id === settings.transcriptionModel
                  ? "Только распознавание аудио"
                  : activeCases.join(", ") || model.purpose;

                return (
                  <li key={model.id} className="rounded-xl bg-secondary/60 p-3">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <span className="font-medium text-foreground">{model.name}</span>
                      <span className="font-mono text-sm text-muted-foreground">{model.id}</span>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{modelUse}</p>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </Card>
  );
}

export function ModelSettingsSection() {
  const { data, error, isLoading } = useSWR(
    "assistant-model-settings",
    fetchAssistantModelSettings,
  );

  return (
    <section className="flex flex-col gap-2" aria-labelledby="model-settings-heading">
      <div>
        <h2 id="model-settings-heading" className="text-base font-semibold text-foreground">
          Провайдеры и модели
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Каждый провайдер закреплён за своей задачей.
        </p>
      </div>
      {isLoading ? (
        <p className="px-1 py-2 text-sm text-muted-foreground" role="status" aria-live="polite">
          Загружаю список моделей…
        </p>
      ) : error ? (
        <p className="px-1 py-2 text-sm text-destructive" role="alert">
          Не удалось загрузить список моделей. Проверьте соединение с API.
        </p>
      ) : data ? (
        <ModelSettingsContent settings={data} />
      ) : null}
    </section>
  );
}
