"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CalendarClock, Clock, Loader2, Pencil, Trash2 } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import {
  buildAndValidateCustomRemindAt,
  formatReminderShortDateTime,
  REMINDER_KIND_LABELS,
  toMskDateAndTimeInputs,
} from "@/entities/reminder/model/config";
import { useReminderStore } from "@/entities/reminder/model/store";
import type { ReminderWithTask } from "@/entities/reminder/model/types";
import {
  fetchUserSettingsApi,
  updateUserSettingsApi,
} from "@/entities/settings/api/user-settings-api";
import { useSettingsStore } from "@/entities/settings/model/store";
import { Button } from "@/shared/ui/button";
import { Card, CardList } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/chip";
import { EmptyState } from "@/shared/ui/empty-state";
import { Field, Input } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";
import { Sheet } from "@/shared/ui/sheet";
import { Switch } from "@/shared/ui/switch";

type NotificationsTab = "settings" | "reminders";

const TIME_HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function SettingsNotificationsPage() {
  const morningSummaryEnabled = useSettingsStore((state) => state.morningSummaryEnabled);
  const morningSummaryTime = useSettingsStore((state) => state.morningSummaryTime);
  const overdueControlEnabled = useSettingsStore((state) => state.overdueControlEnabled);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const logAudit = useAuditStore((state) => state.log);

  const reminders = useReminderStore((state) => state.reminders);
  const isSyncingReminders = useReminderStore((state) => state.isSyncing);
  const remindersSyncError = useReminderStore((state) => state.syncError);
  const syncReminders = useReminderStore((state) => state.syncReminders);
  const updateReminder = useReminderStore((state) => state.updateReminder);
  const cancelReminder = useReminderStore((state) => state.cancelReminder);

  const [tab, setTab] = useState<NotificationsTab>("settings");
  const [summaryTimeInput, setSummaryTimeInput] = useState(morningSummaryTime);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [savingSummary, setSavingSummary] = useState(false);

  const [editingReminder, setEditingReminder] = useState<ReminderWithTask | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingReminder, setSavingReminder] = useState(false);
  const [busyReminderId, setBusyReminderId] = useState<string | null>(null);
  const [reminderActionError, setReminderActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchUserSettingsApi()
      .then((remote) => {
        if (!active) return;
        updateSettings({
          morningSummaryEnabled: remote.dailySummaryEnabled,
          morningSummaryTime: remote.dailySummaryTime,
        });
        setSummaryTimeInput(remote.dailySummaryTime);
      })
      .catch(() => {
        // Keep current local defaults when backend is unavailable.
      });
    return () => {
      active = false;
    };
  }, [updateSettings]);

  const handleTabChange = (next: string) => {
    const target = next as NotificationsTab;
    setTab(target);
    if (target === "reminders") {
      setReminderActionError(null);
      void syncReminders();
    }
  };

  const handleSummaryToggle = async (checked: boolean) => {
    const prev = morningSummaryEnabled;
    setSummaryError(null);
    setSavingSummary(true);
    updateSettings({ morningSummaryEnabled: checked });
    try {
      const saved = await updateUserSettingsApi({ dailySummaryEnabled: checked });
      updateSettings({
        morningSummaryEnabled: saved.dailySummaryEnabled,
        morningSummaryTime: saved.dailySummaryTime,
      });
      setSummaryTimeInput(saved.dailySummaryTime);
      logAudit({
        category: "SETTINGS",
        title: saved.dailySummaryEnabled ? "Утренняя сводка включена" : "Утренняя сводка выключена",
      });
    } catch (caught) {
      updateSettings({ morningSummaryEnabled: prev });
      setSummaryError(
        caught instanceof Error ? caught.message : "Не удалось сохранить настройку сводки",
      );
    } finally {
      setSavingSummary(false);
    }
  };

  const handleSummaryTimeSave = async (nextTime: string) => {
    setSummaryTimeInput(nextTime);
    setSummaryError(null);
    if (!TIME_HM_RE.test(nextTime.trim())) {
      setSummaryError("Укажите корректное время (ЧЧ:ММ)");
      return;
    }

    const prev = morningSummaryTime;
    setSavingSummary(true);
    updateSettings({ morningSummaryTime: nextTime.trim() });
    try {
      const saved = await updateUserSettingsApi({ dailySummaryTime: nextTime.trim() });
      updateSettings({
        morningSummaryEnabled: saved.dailySummaryEnabled,
        morningSummaryTime: saved.dailySummaryTime,
      });
      setSummaryTimeInput(saved.dailySummaryTime);
    } catch (caught) {
      updateSettings({ morningSummaryTime: prev });
      setSummaryTimeInput(prev);
      setSummaryError(
        caught instanceof Error ? caught.message : "Не удалось сохранить время сводки",
      );
    } finally {
      setSavingSummary(false);
    }
  };

  const handleOverdueToggle = (checked: boolean) => {
    updateSettings({ overdueControlEnabled: checked });
    logAudit({
      category: "SETTINGS",
      title: checked ? "Контроль просрочки включён" : "Контроль просрочки выключен",
    });
  };

  const openEditSheet = (reminder: ReminderWithTask) => {
    const parts = toMskDateAndTimeInputs(reminder.remindAt);
    setEditDate(parts.date);
    setEditTime(parts.time);
    setEditError(null);
    setEditingReminder(reminder);
  };

  const handleSaveReminder = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingReminder || savingReminder) return;

    const validated = buildAndValidateCustomRemindAt(editDate, editTime);
    if (validated.error || !validated.iso) {
      setEditError(validated.error ?? "Укажите корректные дату и время");
      return;
    }

    setSavingReminder(true);
    setEditError(null);
    try {
      await updateReminder(editingReminder.id, {
        kind: "CUSTOM",
        remindAt: validated.iso,
        isApproximate: false,
      });
      setEditingReminder(null);
    } catch (caught) {
      setEditError(
        caught instanceof Error ? caught.message : "Не удалось обновить напоминание",
      );
    } finally {
      setSavingReminder(false);
    }
  };

  const handleCancelReminder = async (reminder: ReminderWithTask) => {
    if (busyReminderId) return;
    setBusyReminderId(reminder.id);
    setReminderActionError(null);
    try {
      await cancelReminder(reminder.id);
    } catch (caught) {
      setReminderActionError(
        caught instanceof Error ? caught.message : "Не удалось отменить напоминание",
      );
    } finally {
      setBusyReminderId(null);
    }
  };

  return (
    <div className="space-y-4 pb-6 pt-5">
      <PageHeading
        title="Напоминания и уведомления"
        description="Сводка, контроль просрочки и активные напоминания."
      />

      <SegmentedTabs
        ariaLabel="Разделы уведомлений"
        items={[
          { value: "settings", label: "Настройки" },
          { value: "reminders", label: "Напоминания", count: reminders.length },
        ]}
        value={tab}
        onChange={handleTabChange}
      />

      {tab === "settings" ? (
        <div className="animate-fade-in space-y-4">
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
                disabled={savingSummary}
                onCheckedChange={(checked) => void handleSummaryToggle(checked)}
                label="Утренняя сводка"
              />
            </div>

            <Field
              label="Время отправки"
              htmlFor="settings-summary-time"
              hint="По умолчанию — 08:00 по Москве."
              error={summaryError ?? undefined}
            >
              <Input
                id="settings-summary-time"
                type="time"
                value={summaryTimeInput}
                disabled={!morningSummaryEnabled || savingSummary}
                onChange={(event) => void handleSummaryTimeSave(event.target.value)}
                leadingIcon={<CalendarClock />}
                invalid={Boolean(summaryError)}
                className="pl-10 pr-2.5"
              />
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
      ) : (
        <div className="animate-fade-in space-y-3">
          {remindersSyncError ? <InfoNote>{remindersSyncError}</InfoNote> : null}
          {reminderActionError ? (
            <p role="alert" className="text-[13px] font-medium text-destructive">
              {reminderActionError}
            </p>
          ) : null}

          {isSyncingReminders && reminders.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[14px] text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Загружаем напоминания…
            </div>
          ) : reminders.length === 0 ? (
            <EmptyState
              icon={<Bell />}
              title="Активных напоминаний нет"
              description="Напоминания создаются внутри задач или голосом/текстом через агента."
            />
          ) : (
            <CardList>
              {reminders.map((item) => {
                const projectLabel = item.parentProjectName
                  ? `${item.parentProjectName} / ${item.projectName}`
                  : item.projectName;
                const isBusy = busyReminderId === item.id;

                return (
                  <div key={item.id} className="space-y-2.5 px-4 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/tasks/${item.taskId}`}
                          className="text-[15px] font-semibold leading-snug text-foreground underline-offset-2 hover:text-primary hover:underline"
                        >
                          {item.taskTitle}
                        </Link>
                        <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                          {projectLabel}
                        </p>
                      </div>
                      <Chip tone="outline" className="shrink-0">
                        {REMINDER_KIND_LABELS[item.kind]}
                      </Chip>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                        <Clock className="size-3.5 text-primary" aria-hidden="true" />
                        {formatReminderShortDateTime(item.remindAt)}
                        {item.isApproximate ? (
                          <span className="text-[12px] font-normal text-muted-foreground">
                            · приблизительно
                          </span>
                        ) : null}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => openEditSheet(item)}
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                          Изменить
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void handleCancelReminder(item)}
                          className="text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                        >
                          {isBusy ? (
                            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          )}
                          Отменить
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </CardList>
          )}
        </div>
      )}

      <Sheet
        open={editingReminder !== null}
        onClose={() => setEditingReminder(null)}
        title="Изменить напоминание"
        description={editingReminder ? `Задача: «${editingReminder.taskTitle}»` : undefined}
        footer={
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => setEditingReminder(null)}
              disabled={savingReminder}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              form="reminder-edit-form"
              className="flex-1"
              disabled={savingReminder}
            >
              {savingReminder ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Сохранить
            </Button>
          </div>
        }
      >
        <form id="reminder-edit-form" onSubmit={(e) => void handleSaveReminder(e)} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Дата" htmlFor="rem-edit-date" className="min-w-0">
              <Input
                id="rem-edit-date"
                type="date"
                value={editDate}
                onChange={(event) => setEditDate(event.target.value)}
                leadingIcon={<CalendarClock />}
                className="pl-10 pr-2.5"
              />
            </Field>
            <Field label="Время (МСК)" htmlFor="rem-edit-time" className="min-w-0">
              <Input
                id="rem-edit-time"
                type="time"
                value={editTime}
                onChange={(event) => setEditTime(event.target.value)}
                leadingIcon={<Clock />}
                className="pl-10 pr-2.5"
              />
            </Field>
          </div>

          {editError ? (
            <p role="alert" className="text-[12px] font-medium text-destructive">
              {editError}
            </p>
          ) : null}
        </form>
      </Sheet>
    </div>
  );
}
