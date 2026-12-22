"use client";

import { ScrollText } from "lucide-react";
import { useSettingsStore } from "@/entities/settings/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { DIALOG_CONTEXT_LABELS, type DialogContextTtl } from "@/entities/settings/model/types";
import { ModelSettingsSection } from "./model-settings-section";
import { Card, CardList } from "@/shared/ui/card";
import { Field, Select } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { ListRow } from "@/shared/ui/list-row";
import { PageHeading } from "@/shared/ui/page-heading";
import { Switch } from "@/shared/ui/switch";

export function SettingsAiPage() {
  const historyEnabled = useSettingsStore((state) => state.historyEnabled);
  const dialogContextTtl = useSettingsStore((state) => state.dialogContextTtl);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const logAudit = useAuditStore((state) => state.log);

  const handleHistoryToggle = (checked: boolean) => {
    updateSettings({ historyEnabled: checked });
    logAudit({
      category: "SETTINGS",
      title: checked ? "История действий включена" : "История действий отключена",
      detail: "Технические логи ошибок и безопасности ведутся всегда",
    });
  };

  const handleTtlChange = (value: DialogContextTtl) => {
    updateSettings({ dialogContextTtl: value });
    logAudit({
      category: "SETTINGS",
      title: "Изменено время памяти диалога",
      detail: DIALOG_CONTEXT_LABELS[value],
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

      <Card className="p-4">
        <Field
          label="Память диалога"
          htmlFor="settings-dialog-ttl"
          hint="Кратковременный контекст для продолжения разговора. Очищается автоматически по истечении срока."
        >
          <Select
            id="settings-dialog-ttl"
            value={dialogContextTtl}
            onChange={(event) => handleTtlChange(event.target.value as DialogContextTtl)}
          >
            {Object.entries(DIALOG_CONTEXT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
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
