"use client";

import { useEffect, useMemo, useState } from "react";
import { Bell, CalendarDays, Clock, Flag, Folder, ListTodo, Loader2 } from "lucide-react";
import type {
  PatchPendingActionInput,
  PendingAction,
} from "@/entities/pending-action/model/types";
import { sortProjectsByPriority, type Project } from "@/entities/project/model/types";
import {
  buildAndValidateCustomRemindAt,
  TASK_REMINDER_LABELS,
  toMskDateAndTimeInputs,
} from "@/entities/reminder/model/config";
import type { ReminderDraft, TaskReminderRuleInput } from "@/entities/reminder/model/types";
import { TASK_PRIORITY_LABELS, type Task, type TaskPriority } from "@/entities/task/model/types";
import { getTodayKey } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { Field, Input, Select, Textarea } from "@/shared/ui/field";
import { Sheet } from "@/shared/ui/sheet";
import { Switch } from "@/shared/ui/switch";

export function PendingActionEditSheet({
  action,
  projects,
  tasks = [],
  open,
  onClose,
  onSave,
}: {
  action: PendingAction | null;
  projects: Project[];
  tasks?: Task[];
  open: boolean;
  onClose: () => void;
  onSave: (id: string, patch: PatchPendingActionInput) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState("");
  const [targetTaskId, setTargetTaskId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [dateApproximate, setDateApproximate] = useState(false);
  const [priority, setPriority] = useState<TaskPriority>("NORMAL");
  const [owner, setOwner] = useState("");
  const [assignee, setAssignee] = useState("");
  const [nextStep, setNextStep] = useState("");
  const [description, setDescription] = useState("");
  const [reminderKind, setReminderKind] = useState<TaskReminderRuleInput>("NONE");
  const [reminderDate, setReminderDate] = useState("");
  const [reminderTime, setReminderTime] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isReminderAction = action?.actionType === "reminder.create";

  useEffect(() => {
    if (!action || !open) return;

    if (action.actionType === "reminder.create") {
      setTargetTaskId(action.payload.taskId ?? "");
      const existingReminder = action.payload.reminder;
      if (existingReminder && existingReminder.kind !== "NONE") {
        setReminderKind(existingReminder.kind);
        if (existingReminder.remindAt) {
          const parts = toMskDateAndTimeInputs(existingReminder.remindAt);
          setReminderDate(parts.date);
          setReminderTime(parts.time);
        } else {
          setReminderDate(action.payload.taskDueDate ?? getTodayKey());
          setReminderTime(existingReminder.remindTime ?? "09:00");
        }
      } else if (action.payload.resolvedRemindAt) {
        const parts = toMskDateAndTimeInputs(action.payload.resolvedRemindAt);
        setReminderKind("CUSTOM");
        setReminderDate(parts.date);
        setReminderTime(parts.time);
      } else {
        setReminderKind("CUSTOM");
        setReminderDate(action.payload.taskDueDate ?? getTodayKey());
        setReminderTime("09:00");
      }
      setError(null);
      return;
    }

    setTitle(action.payload.title ?? "");
    setProjectId(action.payload.projectId ?? "");
    setDueDate(action.payload.dueDate ?? "");
    setDueTime(action.payload.dueTime ?? "");
    setDateApproximate(Boolean(action.payload.dateApproximate));
    setPriority(action.payload.priority ?? "NORMAL");
    setOwner(action.payload.owner ?? "");
    setAssignee(action.payload.assignee ?? "");
    setNextStep(action.payload.nextStep ?? "");
    setDescription(action.payload.description ?? "");
    const existingReminder = action.payload.reminder;
    if (existingReminder && existingReminder.kind !== "NONE") {
      setReminderKind(existingReminder.kind);
      if (existingReminder.remindAt) {
        const parts = toMskDateAndTimeInputs(existingReminder.remindAt);
        setReminderDate(parts.date);
        setReminderTime(parts.time);
      } else {
        setReminderDate(action.payload.dueDate ?? getTodayKey());
        setReminderTime(existingReminder.remindTime ?? "09:00");
      }
    } else {
      setReminderKind("NONE");
      setReminderDate(action.payload.dueDate ?? getTodayKey());
      setReminderTime("09:00");
    }
    setError(null);
  }, [action, open]);

  const projectOptions = useMemo(() => {
    const active = projects.filter((project) => !project.archived);
    const activeRootIds = new Set(
      active.filter((project) => project.parentId === null).map((project) => project.id),
    );
    const roots = sortProjectsByPriority(active.filter((project) => project.parentId === null));
    const options: Array<{ id: string; label: string }> = [];

    for (const root of roots) {
      options.push({ id: root.id, label: `[${root.priority}] ${root.name}` });
      const subs = sortProjectsByPriority(
        active.filter((project) => project.parentId === root.id && activeRootIds.has(root.id)),
      );
      for (const sub of subs) {
        options.push({ id: sub.id, label: `↳ ${root.name} / ${sub.name}` });
      }
    }
    return options;
  }, [projects]);

  const taskOptions = useMemo(() => {
    if (!action || action.actionType !== "reminder.create") return [];
    const seen = new Set<string>();
    const options: Array<{ id: string; label: string }> = [];

    for (const candidate of action.candidates) {
      if (candidate.kind !== "target_task" || seen.has(candidate.taskId)) continue;
      seen.add(candidate.taskId);
      const proj = candidate.parentProjectName
        ? `${candidate.parentProjectName} / ${candidate.projectName}`
        : candidate.projectName;
      options.push({ id: candidate.taskId, label: `${candidate.title} (${proj})` });
    }

    if (action.payload.taskId && action.payload.taskTitle && !seen.has(action.payload.taskId)) {
      seen.add(action.payload.taskId);
      const proj = action.payload.projectName
        ? action.payload.parentProjectName
          ? `${action.payload.parentProjectName} / ${action.payload.projectName}`
          : action.payload.projectName
        : null;
      options.push({
        id: action.payload.taskId,
        label: proj ? `${action.payload.taskTitle} (${proj})` : action.payload.taskTitle,
      });
    }

    for (const task of tasks) {
      if (task.status !== "IN_PROGRESS" || seen.has(task.id)) continue;
      seen.add(task.id);
      const proj = task.projectName
        ? task.parentProjectName
          ? `${task.parentProjectName} / ${task.projectName}`
          : task.projectName
        : null;
      options.push({
        id: task.id,
        label: proj ? `${task.title} (${proj})` : task.title,
      });
    }

    return options;
  }, [action, tasks]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!action || saving) return;

    let reminderPayload: ReminderDraft | null = null;
    if (reminderKind === "CUSTOM") {
      const validated = buildAndValidateCustomRemindAt(reminderDate, reminderTime);
      if (validated.error || !validated.iso) {
        setError(validated.error ?? "Укажите корректную дату и время напоминания");
        return;
      }
      reminderPayload = {
        kind: "CUSTOM",
        remindAt: validated.iso,
        remindTime: reminderTime.trim(),
        isApproximate: false,
      };
    } else if (reminderKind !== "NONE") {
      reminderPayload = {
        kind: reminderKind,
        remindAt: null,
        remindTime: null,
        isApproximate: false,
      };
    }

    if (action.actionType === "reminder.create") {
      setSaving(true);
      setError(null);
      try {
        await onSave(action.id, {
          taskId: targetTaskId || null,
          reminder: reminderPayload,
        });
        onClose();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Не удалось сохранить изменения");
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(action.id, {
        title: title.trim() || null,
        projectId: projectId || null,
        dueDate: dueDate.trim() || null,
        dueTime: dueDate.trim() && dueTime.trim() ? dueTime.trim() : null,
        dateApproximate: dueDate.trim() ? dateApproximate : false,
        priority,
        owner: owner.trim() || null,
        assignee: assignee.trim() || null,
        nextStep: nextStep.trim() || null,
        description: description.trim() || null,
        reminder: reminderPayload,
      });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить изменения");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open && action !== null}
      onClose={onClose}
      title={isReminderAction ? "Редактирование напоминания" : "Редактирование черновика"}
      description={
        isReminderAction
          ? "Выберите задачу и время напоминания. Активное напоминание этой задачи будет заменено."
          : "Поправьте поля перед подтверждением. Пустые «Владелец» и «Исполнитель» означают Ольгу."
      }
      footer={
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>
            Отмена
          </Button>
          <Button type="submit" form="pending-action-edit-form" className="flex-1" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Сохранить черновик
          </Button>
        </div>
      }
    >
      <form id="pending-action-edit-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        {isReminderAction ? (
          <>
            <Field label="Задача" htmlFor="pa-edit-target-task">
              <Select
                id="pa-edit-target-task"
                value={targetTaskId}
                onChange={(event) => setTargetTaskId(event.target.value)}
                leadingIcon={<ListTodo />}
              >
                <option value="">Не выбрана</option>
                {taskOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Тип напоминания" htmlFor="pa-edit-reminder">
              <Select
                id="pa-edit-reminder"
                value={reminderKind}
                onChange={(event) => setReminderKind(event.target.value as TaskReminderRuleInput)}
                leadingIcon={<Bell />}
              >
                {Object.entries(TASK_REMINDER_LABELS)
                  .filter(([value]) => value !== "NONE")
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
              </Select>
            </Field>

            {reminderKind === "CUSTOM" ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Дата напоминания" htmlFor="pa-edit-reminder-date" className="min-w-0">
                  <Input
                    id="pa-edit-reminder-date"
                    type="date"
                    value={reminderDate}
                    onChange={(event) => setReminderDate(event.target.value)}
                    leadingIcon={<CalendarDays />}
                    className="pl-10 pr-2.5"
                  />
                </Field>
                <Field label="Время напоминания" htmlFor="pa-edit-reminder-time" className="min-w-0">
                  <Input
                    id="pa-edit-reminder-time"
                    type="time"
                    value={reminderTime}
                    onChange={(event) => setReminderTime(event.target.value)}
                    leadingIcon={<Clock />}
                    className="pl-10 pr-2.5"
                  />
                </Field>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <Field label="Название" htmlFor="pa-edit-title">
              <Input
                id="pa-edit-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Что нужно сделать"
              />
            </Field>

            <Field label="Проект или подпроект" htmlFor="pa-edit-project">
              <Select
                id="pa-edit-project"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                leadingIcon={<Folder />}
              >
                <option value="">Не выбран</option>
                {projectOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Дата" htmlFor="pa-edit-date" className="min-w-0">
                <Input
                  id="pa-edit-date"
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  leadingIcon={<CalendarDays />}
                  className="pl-10 pr-2.5"
                />
              </Field>
              <Field label="Время" htmlFor="pa-edit-time" className="min-w-0">
                <Input
                  id="pa-edit-time"
                  type="time"
                  value={dueTime}
                  onChange={(event) => setDueTime(event.target.value)}
                  leadingIcon={<Clock />}
                  className="pl-10 pr-2.5"
                />
              </Field>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-secondary/60 px-3.5 py-2.5">
              <label htmlFor="pa-edit-approx" className="cursor-pointer">
                <span className="block text-[13px] font-semibold text-foreground">
                  Ориентировочная дата
                </span>
              </label>
              <Switch
                id="pa-edit-approx"
                checked={dateApproximate}
                onCheckedChange={setDateApproximate}
                label="Ориентировочная дата"
              />
            </div>

            <Field label="Приоритет" htmlFor="pa-edit-priority">
              <Select
                id="pa-edit-priority"
                value={priority}
                onChange={(event) => setPriority(event.target.value as TaskPriority)}
                leadingIcon={<Flag />}
              >
                {Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Напоминание" htmlFor="pa-edit-reminder">
              <Select
                id="pa-edit-reminder"
                value={reminderKind}
                onChange={(event) => setReminderKind(event.target.value as TaskReminderRuleInput)}
                leadingIcon={<Bell />}
              >
                {Object.entries(TASK_REMINDER_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>

            {reminderKind === "CUSTOM" ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Дата напоминания" htmlFor="pa-edit-reminder-date" className="min-w-0">
                  <Input
                    id="pa-edit-reminder-date"
                    type="date"
                    value={reminderDate}
                    onChange={(event) => setReminderDate(event.target.value)}
                    leadingIcon={<CalendarDays />}
                    className="pl-10 pr-2.5"
                  />
                </Field>
                <Field label="Время напоминания" htmlFor="pa-edit-reminder-time" className="min-w-0">
                  <Input
                    id="pa-edit-reminder-time"
                    type="time"
                    value={reminderTime}
                    onChange={(event) => setReminderTime(event.target.value)}
                    leadingIcon={<Clock />}
                    className="pl-10 pr-2.5"
                  />
                </Field>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <Field label="Владелец" htmlFor="pa-edit-owner" optional>
                <Input
                  id="pa-edit-owner"
                  value={owner}
                  onChange={(event) => setOwner(event.target.value)}
                  placeholder="Ольга (по умолчанию)"
                />
              </Field>
              <Field label="Исполнитель" htmlFor="pa-edit-assignee" optional>
                <Input
                  id="pa-edit-assignee"
                  value={assignee}
                  onChange={(event) => setAssignee(event.target.value)}
                  placeholder="Ольга (по умолчанию)"
                />
              </Field>
            </div>

            <Field label="Следующий шаг" htmlFor="pa-edit-next-step" optional>
              <Input
                id="pa-edit-next-step"
                value={nextStep}
                onChange={(event) => setNextStep(event.target.value)}
                placeholder="Конкретное ближайшее действие"
              />
            </Field>

            <Field label="Описание" htmlFor="pa-edit-description" optional>
              <Textarea
                id="pa-edit-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Контекст, роль, условия, детали"
                rows={3}
              />
            </Field>
          </>
        )}

        {error ? (
          <p role="alert" className="text-[12px] font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}
