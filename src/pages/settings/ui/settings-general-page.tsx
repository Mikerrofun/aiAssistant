"use client";

import { useSettingsStore } from "@/entities/settings/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { Card } from "@/shared/ui/card";
import { Field, Select } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";

const TIMEZONES = [
  { value: "Europe/Moscow", label: "Europe/Moscow · МСК (UTC+3)" },
  { value: "Europe/Yekaterinburg", label: "Europe/Yekaterinburg (UTC+5)" },
  { value: "Asia/Novosibirsk", label: "Asia/Novosibirsk (UTC+7)" },
];

export function SettingsGeneralPage() {
  const timezone = useSettingsStore((state) => state.timezone);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const logAudit = useAuditStore((state) => state.log);

  const handleChange = (value: string) => {
    updateSettings({ timezone: value });
    logAudit({
      category: "SETTINGS",
      title: "Изменён часовой пояс",
      detail: value,
    });
  };

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Общие"
        description="Базовые параметры отображения дат и времени."
      />

      <Card className="p-4">
        <Field
          label="Часовой пояс"
          htmlFor="settings-timezone"
          hint="Основной пояс — Europe/Moscow. В нём рассчитываются сводки и напоминания."
        >
          <Select
            id="settings-timezone"
            value={timezone}
            onChange={(event) => handleChange(event.target.value)}
          >
            {TIMEZONES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      <InfoNote>
        Время в задачах, напоминаниях и сводках отображается в выбранном часовом поясе. Расписания
        фоновых операций используют Europe/Moscow.
      </InfoNote>
    </div>
  );
}
