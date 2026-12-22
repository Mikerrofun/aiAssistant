"use client";

import { CalendarClock } from "lucide-react";
import { useSettingsStore } from "@/entities/settings/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { REMINDER_RULE_LABELS, type ReminderRule } from "@/entities/settings/model/types";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { Switch } from "@/shared/ui/switch";

export function SettingsNotificationsPage() {
  const morningSummaryEnabled = useSettingsStore((state) => state.morningSummaryEnabled);
  const morningSummaryTime = useSettingsStore((state) => state.morningSummaryTime);
  const reminderRule = useSettingsStore((state) => state.reminderRule);
  const overdueControlEnabled = useSettingsStore((state) => state.overdueControlEnabled);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const logAudit = useAuditStore((state) => state.log);

  const handleSummaryToggle = (checked: boolean) => {
    updateSettings({ morningSummaryEnabled: checked });
    logAudit({
      category: "SETTINGS",
      title: checked ? "Утренняя сводка включена" : "Утренняя сводка выключена",
    });
  };

  const handleReminderRule = (value: ReminderRule) => {
    updateSettings({ reminderRule: value });
    logAudit({
      category: "SETTINGS",
      title: "Изменено правило напоминаний",
      detail: REMINDER_RULE_LABELS[value],
    });
  };

  const handleOverdueToggle = (checked: boolean) => {
    updateSettings({ overdueControlEnabled: checked });
    logAudit({
      category: "SETTINGS",
      title: checked ? "Контроль просрочки включён" : "Контроль просрочки выключен",
    });
  };

  return (
    <div className="space-y-4 pb-6 pt-5">
      <PageHeading
        title="Уведомления и расписания"
        description="Сводка, напоминания о сроках и контроль просрочки."
      />

      <Card className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-foreground">Утренняя сводка</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
              Задачи на сегодня и завтра, просрочка и группировка по проектам.
            </p>
          </div>
          <Switch
            checked={morningSummaryEnabled}
            onCheckedChange={handleSummaryToggle}
            label="Утренняя сводка"
          />
        </div>

        <Field
          label="Время отправки"
          htmlFor="settings-summary-time"
          hint="По умолчанию — 08:30 по Москве."
        >
          <Input
            id="settings-summary-time"
            type="time"
            value={morningSummaryTime}
            disabled={!morningSummaryEnabled}
            onChange={(event) => updateSettings({ morningSummaryTime: event.target.value })}
            leadingIcon={<CalendarClock />}
            className="pl-10 pr-2.5"
          />
        </Field>
      </Card>

      <Card className="p-4">
        <Field
          label="Напоминание о сроке задачи"
          htmlFor="settings-reminder-rule"
          hint="Базовое правило: за один календарный день до даты."
        >
          <Select
            id="settings-reminder-rule"
            value={reminderRule}
            onChange={(event) => handleReminderRule(event.target.value as ReminderRule)}
          >
            {Object.entries(REMINDER_RULE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      <Card className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-foreground">Контроль просрочки</p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
            Отдельное сообщение, если задача просрочена больше чем на три дня.
          </p>
        </div>
        <Switch
          checked={overdueControlEnabled}
          onCheckedChange={handleOverdueToggle}
          label="Контроль просрочки"
        />
      </Card>

      <InfoNote>
        Подборки идей приходят по понедельникам, средам, четвергам и субботам с 08:00 до 09:00 МСК.
        Пять новых идей за подборку.
      </InfoNote>
    </div>
  );
}
