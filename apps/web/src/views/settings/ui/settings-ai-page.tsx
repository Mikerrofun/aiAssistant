"use client";

import { useEffect, useRef } from "react";
import { ScrollText } from "lucide-react";
import { useSettingsStore } from "@/entities/settings/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { useAssistantSettings } from "@/entities/settings/model/use-assistant-settings";
import {
  CONTEXT_TTL_DISABLED,
  CONTEXT_TTL_LABELS,
  CONTEXT_TTL_OPTIONS,
  DEFAULT_CONTEXT_TTL_MINUTES,
  type ContextTtlPreset,
} from "@/entities/settings/model/types";
import { ModelSettingsSection } from "./model-settings-section";
import { Card, CardList } from "@/shared/ui/card";
import { InfoNote } from "@/shared/ui/info-note";
import { ListRow } from "@/shared/ui/list-row";
import { OptionCard } from "@/shared/ui/option-card";
import { PageHeading } from "@/shared/ui/page-heading";
import { Switch } from "@/shared/ui/switch";

export function SettingsAiPage() {
  const historyEnabled = useSettingsStore((state) => state.historyEnabled);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const logAudit = useAuditStore((state) => state.log);
  const {
    contextTtlMinutes,
    isMemoryEnabled,
    isLoading,
    isSaving,
    loadError,
    saveError,
    setContextTtlMinutes,
  } = useAssistantSettings();
  const lastActiveTtlRef = useRef<ContextTtlPreset>(DEFAULT_CONTEXT_TTL_MINUTES);

  useEffect(() => {
    if (contextTtlMinutes !== CONTEXT_TTL_DISABLED) {
      lastActiveTtlRef.current = contextTtlMinutes;
    }
  }, [contextTtlMinutes]);

  const handleHistoryToggle = (checked: boolean) => {
    updateSettings({ historyEnabled: checked });
    logAudit({
      category: "SETTINGS",
      title: checked ? "История действий включена" : "История действий отключена",
      detail: "Технические логи ошибок и безопасности ведутся всегда",
    });
  };

  const handleMemoryToggle = async (checked: boolean) => {
    if (isLoading || isSaving) return;
    const nextValue = checked ? lastActiveTtlRef.current : CONTEXT_TTL_DISABLED;
    const saved = await setContextTtlMinutes(nextValue);
    if (!saved) return;
    logAudit({
      category: "SETTINGS",
      title: checked ? "Память диалога включена" : "Память диалога выключена",
      detail: CONTEXT_TTL_LABELS[nextValue],
    });
  };

  const handleTtlSelect = async (value: ContextTtlPreset) => {
    if (isLoading || isSaving || value === contextTtlMinutes) return;
    lastActiveTtlRef.current = value;
    const saved = await setContextTtlMinutes(value);
    if (!saved) return;
    logAudit({
      category: "SETTINGS",
      title: "Изменено время памяти диалога",
      detail: CONTEXT_TTL_LABELS[value],
    });
  };

  return (
    <div className="space-y-4 pb-6 pt-5">
      <PageHeading
        title="ИИ и память"
        description="История действий и кратковременный контекст диалога."
      />

      <Card className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-foreground">Сохранять историю действий</p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
            Управляет пользовательской историей операций. Технические логи ошибок и безопасности
            ведутся всегда.
          </p>
        </div>
        <Switch
          checked={historyEnabled}
          onCheckedChange={handleHistoryToggle}
          label="Сохранять историю действий"
        />
      </Card>

      <Card className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-foreground">Использовать память</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
              Передаёт агенту недавний контекст диалога. По истечении выбранного срока старые
              записи не учитываются.
            </p>
          </div>
          <Switch
            checked={isMemoryEnabled}
            disabled={isLoading || isSaving}
            onCheckedChange={(checked) => void handleMemoryToggle(checked)}
            label="Использовать память"
          />
        </div>

        {isMemoryEnabled ? (
          <div
            role="radiogroup"
            aria-label="Срок хранения памяти диалога"
            className="grid grid-cols-2 gap-2"
          >
            {CONTEXT_TTL_OPTIONS.map((option) => (
              <OptionCard
                key={option.value}
                role="radio"
                soft
                selected={contextTtlMinutes === option.value}
                onSelect={() => void handleTtlSelect(option.value)}
                title={option.label}
                className="items-center px-3 py-2.5"
              />
            ))}
          </div>
        ) : (
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            Память выключена — запросы к агенту отправляются без контекста предыдущих сообщений.
          </p>
        )}

        {isLoading ? (
          <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
            Загружаю настройку памяти…
          </p>
        ) : null}
        {loadError ? (
          <p className="text-xs text-destructive" role="alert">
            {loadError}
          </p>
        ) : null}
        {saveError ? (
          <p className="text-xs text-destructive" role="alert">
            {saveError}
          </p>
        ) : null}
      </Card>

      <ModelSettingsSection />

      <CardList>
        <ListRow
          href="/settings/audit"
          icon={<ScrollText />}
          title="Журнал действий"
          subtitle="Посмотреть последние операции ассистента"
        />
      </CardList>

      <InfoNote>
        Ассистент предлагает действия, но сохраняет изменения только после вашего подтверждения.
        Чтение и поиск подтверждения не требуют.
      </InfoNote>
    </div>
  );
}
