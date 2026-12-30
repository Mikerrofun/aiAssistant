"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronDown, Clock, Flag, Folder, Loader2 } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import { sortProjectsByPriority } from "@/entities/project/model/types";
import {
  cancelReminderApi,
  createTaskReminderApi,
  updateReminderApi,
} from "@/entities/reminder/api/reminders-api";
import {
  buildAndValidateCustomRemindAt,
  DEFAULT_REMINDER_TIME,
  formatReminderShortDateTime,
  REMINDER_KIND_LABELS,
  resolvePendingReminderPreview,
  TASK_REMINDER_LABELS,
  toMskDateAndTimeInputs,
} from "@/entities/reminder/model/config";
import type {
  Reminder,
  ReminderDraft,
  TaskReminderRuleInput,
} from "@/entities/reminder/model/types";
import { useTaskStore } from "@/entities/task/model/store";
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type TaskInput,
  type TaskPriority,
  type TaskStatus,
} from "@/entities/task/model/types";
import { cn } from "@/shared/lib/cn";
import { getTodayKey } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/shared/ui/field";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";
import { Switch } from "@/shared/ui/switch";

type FieldErrors = Partial<
  Record<"title" | "projectId" | "dueDate" | "reminderDate" | "reminderTime" | "submit", string>
>;

function extractReminderState(reminder: Reminder | undefined, fallbackDate: string): {
  kind: TaskReminderRuleInput;
  date: string;
  time: string;
} {
  if (!reminder || reminder.status !== "PENDING" || reminder.kind === "OVERDUE_3_DAYS") {
    return { kind: "NONE", date: fallbackDate, time: DEFAULT_REMINDER_TIME };
  }
  const parts = toMskDateAndTimeInputs(reminder.remindAt);
  return {
    kind: reminder.kind,
    date: parts.date || fallbackDate,
    time: parts.time || DEFAULT_REMINDER_TIME,
  };
}

export function TaskForm({
  mode,
  taskId,
  initialProjectId,
}: {
  mode: "create" | "edit";
  taskId?: string;
  initialProjectId?: string;
}) {
  const router = useRouter();
  const projects = useProjectStore((state) => state.projects);
  const projectsLoaded = useProjectStore((state) => state.loaded);
  const syncProjects = useProjectStore((state) => state.syncProjects);
  const tasks = useTaskStore((state) => state.tasks);
  const fetchTaskById = useTaskStore((state) => state.fetchTaskById);
  const createTask = useTaskStore((state) => state.createTask);
  const updateTask = useTaskStore((state) => state.updateTask);
  const setTaskStatus = useTaskStore((state) => state.setTaskStatus);
  const setTaskReminders = useTaskStore((state) => state.setTaskReminders);
  const logAudit = useAuditStore((state) => state.log);

  const existingTask =
    mode === "edit" && taskId ? tasks.find((task) => task.id === taskId) : undefined;
  const existingReminder = existingTask?.reminders?.find(
    (item) => item.status === "PENDING" && item.kind !== "OVERDUE_3_DAYS",
  );
  const initialReminderState = extractReminderState(
    existingReminder,
    existingTask?.dueDate ?? getTodayKey(),
  );

  const [loadingTask, setLoadingTask] = useState(mode === "edit" && !existingTask);
  const [hydratedId, setHydratedId] = useState<string | null>(existingTask?.id ?? null);

  const [title, setTitle] = useState(existingTask?.title ?? "");
  const [projectId, setProjectId] = useState(existingTask?.projectId ?? initialProjectId ?? "");
  const [dueDate, setDueDate] = useState(existingTask?.dueDate ?? getTodayKey());
  const [dueTime, setDueTime] = useState(existingTask?.dueTime ?? "");
  const [priority, setPriority] = useState<TaskPriority>(existingTask?.priority ?? "NORMAL");
  const [status, setStatus] = useState<TaskStatus>(existingTask?.status ?? "IN_PROGRESS");
  const [owner, setOwner] = useState(existingTask?.owner ?? "");
  const [assignee, setAssignee] = useState(existingTask?.assignee ?? "");
  const [nextStep, setNextStep] = useState(existingTask?.nextStep ?? "");
  const [description, setDescription] = useState(existingTask?.description ?? "");
  const [reminder, setReminder] = useState<TaskReminderRuleInput>(
    mode === "edit" ? initialReminderState.kind : "DAY_BEFORE",
  );
  const [reminderDate, setReminderDate] = useState(initialReminderState.date);
  const [reminderTime, setReminderTime] = useState(initialReminderState.time);
  const [dateApproximate, setDateApproximate] = useState(Boolean(existingTask?.dateApproximate));
  const [showAdvanced, setShowAdvanced] = useState(Boolean(existingReminder));
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    if (!projectsLoaded) {
      void syncProjects();
    }
  }, [projectsLoaded, syncProjects]);

  useEffect(() => {
    if (mode !== "edit" || !taskId) return;
    if (existingTask && hydratedId !== existingTask.id) {
      const nextRem = existingTask.reminders?.find(
        (item) => item.status === "PENDING" && item.kind !== "OVERDUE_3_DAYS",
      );
      const remState = extractReminderState(nextRem, existingTask.dueDate ?? getTodayKey());
      setTitle(existingTask.title);
      setProjectId(existingTask.projectId ?? "");
      setDueDate(existingTask.dueDate ?? "");
      setDueTime(existingTask.dueTime ?? "");
      setPriority(existingTask.priority);
      setStatus(existingTask.status);
      setOwner(existingTask.owner ?? "");
      setAssignee(existingTask.assignee ?? "");
      setNextStep(existingTask.nextStep ?? "");
      setDescription(existingTask.description ?? "");
      setDateApproximate(Boolean(existingTask.dateApproximate));
      setReminder(remState.kind);
      setReminderDate(remState.date);
      setReminderTime(remState.time);
      if (nextRem) setShowAdvanced(true);
      setHydratedId(existingTask.id);
      setLoadingTask(false);
      return;
    }
    if (!existingTask) {
      setLoadingTask(true);
      void fetchTaskById(taskId).finally(() => setLoadingTask(false));
    }
  }, [mode, taskId, existingTask, hydratedId, fetchTaskById]);

  const reminderPreview = useMemo(() => {
    if (reminder === "NONE") return null;
    const customIso =
      reminder === "CUSTOM" ? buildAndValidateCustomRemindAt(reminderDate, reminderTime).iso : null;
    return resolvePendingReminderPreview({
      reminder: {
        kind: reminder,
        remindAt: customIso,
        remindTime: reminder === "CUSTOM" ? reminderTime.trim() || null : null,
      },
      dueDate: dueDate || null,
      dueTime: dueTime || null,
    });
  }, [reminder, reminderDate, reminderTime, dueDate, dueTime]);

  const reminderSummaryText = !reminderPreview
    ? "Без напоминания"
    : reminderPreview.willCreate
      ? `Напоминание: ${formatReminderShortDateTime(reminderPreview.remindAtIso)}${reminderPreview.isApproximate ? " (~)" : ""} · ${REMINDER_KIND_LABELS[reminderPreview.kind]}`
      : reminderPreview.reason;

  const projectOptions = useMemo(() => {
    const visible = projects.filter((project) => !project.archived || project.id === projectId);
    const roots = sortProjectsByPriority(visible.filter((project) => project.parentId === null));
    const options: Array<{ id: string; label: string }> = [];

    for (const root of roots) {
      options.push({
        id: root.id,
        label: `[${root.priority}] ${root.name}${root.archived ? " · архив" : ""}`,
      });
      const subs = sortProjectsByPriority(
        visible.filter((project) => project.parentId === root.id),
      );
      for (const sub of subs) {
        options.push({
          id: sub.id,
          label: `↳ ${root.name} / ${sub.name}${sub.archived ? " · архив" : ""}`,
        });
      }
    }
    return options;
  }, [projects, projectId]);

  if (mode === "edit" && loadingTask) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-[14px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Загружаем задачу…
      </div>
    );
  }

  if (mode === "edit" && !existingTask) {
    return (
      <div className="space-y-5 pb-6 pt-5">
        <PageHeading
          title="Задача не найдена"
          description="Возможно, она была удалена или ссылка устарела."
        />
        <EmptyState
          title="Не удалось открыть задачу"
          description="Вернитесь к списку проектов и выберите задачу заново."
          action={<Button onClick={() => router.push("/projects")}>К проектам</Button>}
        />
      </div>
    );
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const nextErrors: FieldErrors = {};
    if (!title.trim()) nextErrors.title = "Укажите название задачи";
    if (!projectId) nextErrors.projectId = "Выберите проект";
    if (!dueDate) nextErrors.dueDate = "Укажите дату задачи";

    let customRemindIso: string | null = null;
    if (reminder === "CUSTOM") {
      const validated = buildAndValidateCustomRemindAt(reminderDate, reminderTime);
      if (validated.error) {
        nextErrors.reminderTime = validated.error;
      } else {
        customRemindIso = validated.iso;
      }
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const reminderDraft: ReminderDraft | null =
      reminder === "NONE"
        ? null
        : reminder === "CUSTOM"
          ? {
              kind: "CUSTOM",
              remindAt: customRemindIso,
              remindTime: reminderTime.trim(),
              isApproximate: false,
            }
          : {
              kind: reminder,
              remindAt: null,
              remindTime: null,
              isApproximate: false,
            };

    const input: TaskInput = {
      title,
      description,
      projectId,
      owner: owner.trim() || null,
      assignee: assignee.trim() || null,
      nextStep: nextStep.trim() || null,
      dueDate,
      dueTime: dueTime || null,
      dateApproximate,
      priority,
      status,
      ...(mode === "create" ? { reminder: reminderDraft } : {}),
    };

    const projectName = projects.find((project) => project.id === projectId)?.name ?? "Проект";

    setSubmitting(true);
    try {
      if (mode === "create") {
        await createTask(input);
        logAudit({
          category: "TASK",
          title: "Создана задача",
          detail: `«${input.title.trim()}» · ${projectName}`,
        });
      } else if (taskId) {
        const updatedTask = await updateTask(taskId, input);
        let nextReminders = updatedTask.reminders ?? [];

        if (status === "IN_PROGRESS") {
          const currentEditable = nextReminders.find(
            (item) => item.status === "PENDING" && item.kind !== "OVERDUE_3_DAYS",
          );
          if (!reminderDraft && currentEditable) {
            await cancelReminderApi(currentEditable.id);
            nextReminders = nextReminders.filter((item) => item.id !== currentEditable.id);
            setTaskReminders(taskId, nextReminders);
          } else if (reminderDraft && currentEditable) {
            const existingParts = toMskDateAndTimeInputs(currentEditable.remindAt);
            const changed =
              currentEditable.kind !== reminderDraft.kind ||
              (reminderDraft.kind === "CUSTOM" &&
                (existingParts.date !== reminderDate.trim() ||
                  existingParts.time !== reminderTime.trim()));
            if (changed) {
              const savedReminder = await updateReminderApi(currentEditable.id, {
                kind: reminderDraft.kind as Exclude<Reminder["kind"], "OVERDUE_3_DAYS">,
                remindAt: reminderDraft.remindAt ?? undefined,
                remindTime: reminderDraft.remindTime ?? undefined,
              });
              nextReminders = nextReminders
                .map((item) => (item.id === savedReminder.id ? savedReminder : item))
                .sort((a, b) => Date.parse(a.remindAt) - Date.parse(b.remindAt));
              setTaskReminders(taskId, nextReminders);
            }
          } else if (reminderDraft && !currentEditable) {
            const createdReminder = await createTaskReminderApi(taskId, reminderDraft);
            nextReminders = [...nextReminders, createdReminder].sort(
              (a, b) => Date.parse(a.remindAt) - Date.parse(b.remindAt),
            );
            setTaskReminders(taskId, nextReminders);
          }
        }

        logAudit({
          category: "TASK",
          title: "Изменена задача",
          detail: `«${input.title.trim()}» · ${projectName}`,
        });
      }
      router.push(`/projects/${projectId}`);
    } catch (caught) {
      setErrors({
        submit: caught instanceof Error ? caught.message : "Не удалось сохранить задачу",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = () => {
    if (projectId) {
      router.push(`/projects/${projectId}`);
    } else {
      router.push("/tasks");
    }
  };

  const handleCancelTask = async () => {
    if (!taskId || submitting) return;
    setSubmitting(true);
    try {
      await setTaskStatus(taskId, "CANCELLED");
      logAudit({
        category: "TASK",
        title: "Задача отменена",
        detail: `«${existingTask?.title ?? title}»`,
        outcome: "CANCELLED",
      });
      router.push(existingTask?.projectId ? `/projects/${existingTask.projectId}` : "/tasks");
    } catch (caught) {
      setErrors({
        submit: caught instanceof Error ? caught.message : "Не удалось отменить задачу",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      className="flex min-h-full flex-col pt-5"
    >
      <div className="flex-1 space-y-5">
        <PageHeading
          title={mode === "create" ? "Новая задача" : "Редактирование задачи"}
          description="Проверьте данные перед сохранением"
        />

        <div className="space-y-4">
          <Field label="Название" htmlFor="task-title" error={errors.title}>
            <Input
              id="task-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Например, подготовить презентацию"
              invalid={Boolean(errors.title)}
              aria-describedby={errors.title ? "task-title-error" : undefined}
            />
          </Field>

          <Field label="Проект или подпроект" htmlFor="task-project" error={errors.projectId}>
            <Select
              id="task-project"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              leadingIcon={<Folder />}
              invalid={Boolean(errors.projectId)}
              aria-describedby={errors.projectId ? "task-project-error" : undefined}
            >
              <option value="" disabled>
                Выберите проект
              </option>
              {projectOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Дата задачи" htmlFor="task-date" error={errors.dueDate} className="min-w-0">
              <Input
                id="task-date"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                leadingIcon={<CalendarDays />}
                invalid={Boolean(errors.dueDate)}
                className="pl-10 pr-2.5"
                aria-describedby={errors.dueDate ? "task-date-error" : undefined}
              />
            </Field>
            <Field label="Время задачи" htmlFor="task-time" className="min-w-0">
              <Input
                id="task-time"
                type="time"
                value={dueTime}
                onChange={(event) => setDueTime(event.target.value)}
                leadingIcon={<Clock />}
                className="pl-10 pr-2.5"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Владелец" htmlFor="task-owner" optional>
              <Input
                id="task-owner"
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
                placeholder="Ольга (по умолчанию)"
              />
            </Field>
            <Field label="Исполнитель" htmlFor="task-assignee" optional>
              <Input
                id="task-assignee"
                value={assignee}
                onChange={(event) => setAssignee(event.target.value)}
                placeholder="Ольга (по умолчанию)"
              />
            </Field>
          </div>

          <Field label="Следующий шаг" htmlFor="task-next-step" optional>
            <Input
              id="task-next-step"
              value={nextStep}
              onChange={(event) => setNextStep(event.target.value)}
              placeholder="Конкретное ближайшее действие"
            />
          </Field>

          <Card className="overflow-hidden">
            <button
              type="button"
              aria-expanded={showAdvanced}
              aria-controls="task-advanced"
              onClick={() => setShowAdvanced((value) => !value)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left outline-none transition-colors hover:bg-secondary/40 focus-visible:bg-secondary/40"
            >
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-primary-soft-foreground">
                  Доп. настройки · напоминания
                </span>
                <span
                  className={cn(
                    "mt-0.5 block truncate text-[12px]",
                    reminderPreview && !reminderPreview.willCreate
                      ? "font-medium text-amber-700"
                      : "text-muted-foreground",
                  )}
                >
                  {reminderSummaryText}
                </span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4.5 shrink-0 text-primary-soft-foreground transition-transform duration-200",
                  showAdvanced && "rotate-180",
                )}
              />
            </button>
            {showAdvanced ? (
              <div
                id="task-advanced"
                className="animate-fade-in space-y-4 border-t border-border/80 px-4 pb-4 pt-4"
              >
                <Field label="Напоминание" htmlFor="task-reminder">
                  <Select
                    id="task-reminder"
                    value={reminder}
                    onChange={(event) => {
                      const next = event.target.value as TaskReminderRuleInput;
                      setReminder(next);
                      if (next === "CUSTOM" && !reminderDate) {
                        setReminderDate(dueDate || getTodayKey());
                      }
                      setErrors((prev) => ({ ...prev, reminderTime: undefined }));
                    }}
                  >
                    {Object.entries(TASK_REMINDER_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>

                {mode === "edit" && existingReminder ? (
                  <p className="text-[12px] text-muted-foreground">
                    Сейчас запланировано: {formatReminderShortDateTime(existingReminder.remindAt)}
                    {existingReminder.isApproximate ? " · приблизительно" : ""}
                  </p>
                ) : null}

                {dueDate === getTodayKey() && reminder === "DAY_BEFORE" ? (
                  <p className="rounded-xl bg-secondary/70 px-3 py-2 text-[12px] leading-relaxed text-muted-foreground">
                    {dueTime
                      ? "Задача на сегодня — напоминание «За день» сработает за 2 часа до времени задачи (если это время ещё в будущем)."
                      : "Задача на сегодня без указанного времени — напоминание «За день» не будет создано."}
                  </p>
                ) : null}

                {reminder === "CUSTOM" ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Дата напоминания" htmlFor="task-reminder-date" className="min-w-0">
                        <Input
                          id="task-reminder-date"
                          type="date"
                          value={reminderDate}
                          onChange={(event) => setReminderDate(event.target.value)}
                          leadingIcon={<CalendarDays />}
                          invalid={Boolean(errors.reminderTime)}
                          className="pl-10 pr-2.5"
                        />
                      </Field>
                      <Field
                        label="Время напоминания"
                        htmlFor="task-reminder-time"
                        className="min-w-0"
                      >
                        <Input
                          id="task-reminder-time"
                          type="time"
                          value={reminderTime}
                          onChange={(event) => setReminderTime(event.target.value)}
                          leadingIcon={<Clock />}
                          invalid={Boolean(errors.reminderTime)}
                          className="pl-10 pr-2.5"
                        />
                      </Field>
                    </div>
                    {errors.reminderTime ? (
                      <p role="alert" className="text-[12px] font-medium text-destructive">
                        {errors.reminderTime}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-3 rounded-xl bg-secondary/60 px-3.5 py-3">
                  <label htmlFor="task-approximate" className="cursor-pointer">
                    <span className="block text-[14px] font-semibold text-foreground">
                      Дата приблизительная
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-relaxed text-muted-foreground">
                      Срок будет отмечен как ориентировочный
                    </span>
                  </label>
                  <Switch
                    id="task-approximate"
                    checked={dateApproximate}
                    onCheckedChange={setDateApproximate}
                    label="Дата приблизительная"
                  />
                </div>
              </div>
            ) : null}
          </Card>

          <Field label="Приоритет" htmlFor="task-priority">
            <Select
              id="task-priority"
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

          <Field label="Статус" htmlFor="task-status">
            <Select
              id="task-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as TaskStatus)}
            >
              {Object.entries(TASK_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Описание" htmlFor="task-description" optional>
            <Textarea
              id="task-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Материалы для встречи с партнёрами"
              rows={3}
            />
          </Field>

          {errors.submit ? (
            <p role="alert" className="text-[13px] font-medium text-destructive">
              {errors.submit}
            </p>
          ) : null}
        </div>
      </div>

      <StickyBar>
        <Button type="submit" size="lg" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          {mode === "create" ? "Подтвердить создание" : "Сохранить изменения"}
        </Button>
        <div className="mt-1 flex items-center justify-center gap-2">
          <Button type="button" variant="ghost" onClick={handleCancel} disabled={submitting}>
            Отмена
          </Button>
          {mode === "edit" && existingTask && existingTask.status !== "CANCELLED" ? (
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => void handleCancelTask()}
              className="text-destructive hover:bg-destructive-soft hover:text-destructive"
            >
              Отменить задачу
            </Button>
          ) : null}
        </div>
      </StickyBar>
    </form>
  );
}
