"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronDown, Clock, Flag, Folder } from "lucide-react";
import { useProjectStore } from "@/entities/project/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import {
  TASK_PRIORITY_LABELS,
  TASK_REMINDER_LABELS,
  TASK_STATUS_LABELS,
  type TaskInput,
  type TaskPriority,
  type TaskReminder,
  type TaskStatus,
} from "@/entities/task/model/types";
import { useAuditStore } from "@/entities/audit/model/store";
import { getTodayKey } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/shared/ui/field";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";
import { Switch } from "@/shared/ui/switch";
import { cn } from "@/shared/lib/cn";

type FieldErrors = Partial<Record<"title" | "projectId" | "dueDate" | "reminderTime", string>>;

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
  const tasks = useTaskStore((state) => state.tasks);
  const createTask = useTaskStore((state) => state.createTask);
  const updateTask = useTaskStore((state) => state.updateTask);
  const setTaskStatus = useTaskStore((state) => state.setTaskStatus);
  const logAudit = useAuditStore((state) => state.log);

  const existingTask = mode === "edit" && taskId ? tasks.find((task) => task.id === taskId) : undefined;

  const [title, setTitle] = useState(existingTask?.title ?? "");
  const [projectId, setProjectId] = useState(existingTask?.projectId ?? initialProjectId ?? "");
  const [dueDate, setDueDate] = useState(existingTask?.dueDate ?? getTodayKey());
  const [dueTime, setDueTime] = useState(existingTask?.dueTime ?? "");
  const [priority, setPriority] = useState<TaskPriority>(existingTask?.priority ?? "NORMAL");
  const [status, setStatus] = useState<TaskStatus>(existingTask?.status ?? "IN_PROGRESS");
  const [description, setDescription] = useState(existingTask?.description ?? "");
  const [reminder, setReminder] = useState<TaskReminder>(existingTask?.reminder ?? "DAY_BEFORE");
  const [reminderTime, setReminderTime] = useState(existingTask?.reminderTime ?? "09:00");
  const [dateApproximate, setDateApproximate] = useState(Boolean(existingTask?.dateApproximate));
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  const projectOptions = useMemo(
    () => projects.filter((project) => !project.archived || project.id === projectId),
    [projects, projectId],
  );

  if (mode === "edit" && !existingTask) {
    return (
      <div className="space-y-5 pt-5 pb-6">
        <PageHeading title="Задача не найдена" description="Возможно, она была удалена или ссылка устарела." />
        <EmptyState
          title="Не удалось открыть задачу"
          description="Вернитесь к списку проектов и выберите задачу заново."
          action={<Button onClick={() => router.push("/projects")}>К проектам</Button>}
        />
      </div>
    );
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const nextErrors: FieldErrors = {};
    if (!title.trim()) nextErrors.title = "Укажите название задачи";
    if (!projectId) nextErrors.projectId = "Выберите проект";
    if (!dueDate) nextErrors.dueDate = "Укажите дату задачи";
    if (reminder === "CUSTOM" && !reminderTime) nextErrors.reminderTime = "Укажите время напоминания";

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: TaskInput = {
      title,
      description,
      projectId,
      dueDate,
      dueTime: dueTime || null,
      dateApproximate,
      priority,
      status,
      reminder,
      reminderTime: reminder === "CUSTOM" ? reminderTime : null,
    };

    const projectName = projects.find((project) => project.id === projectId)?.name ?? "Проект";

    if (mode === "create") {
      createTask(input);
      logAudit({
        category: "TASK",
        title: "Создана задача",
        detail: `«${input.title.trim()}» · ${projectName}`,
      });
    } else if (taskId) {
      updateTask(taskId, input);
      logAudit({
        category: "TASK",
        title: "Изменена задача",
        detail: `«${input.title.trim()}» · ${projectName}`,
      });
    }

    router.push(`/projects/${projectId}`);
  };

  const handleCancel = () => {
    if (projectId) {
      router.push(`/projects/${projectId}`);
    } else {
      router.push("/tasks");
    }
  };

  const handleCancelTask = () => {
    if (!taskId) return;
    setTaskStatus(taskId, "CANCELLED");
    logAudit({
      category: "TASK",
      title: "Задача отменена",
      detail: `«${existingTask?.title ?? title}»`,
      outcome: "CANCELLED",
    });
    router.push(existingTask?.projectId ? `/projects/${existingTask.projectId}` : "/tasks");
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-full flex-col pt-5">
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

          <Field label="Проект" htmlFor="task-project" error={errors.projectId}>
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
              {projectOptions.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                  {project.archived ? " · архив" : ""}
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

          <Card className="overflow-hidden">
            <button
              type="button"
              aria-expanded={showAdvanced}
              aria-controls="task-advanced"
              onClick={() => setShowAdvanced((value) => !value)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left outline-none transition-colors hover:bg-secondary/40 focus-visible:bg-secondary/40"
            >
              <span className="text-[14px] font-semibold text-primary-soft-foreground">
                Доп. настройки · напоминания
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
                    onChange={(event) => setReminder(event.target.value as TaskReminder)}
                  >
                    {Object.entries(TASK_REMINDER_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>

                {reminder === "CUSTOM" ? (
                  <Field label="Время напоминания" htmlFor="task-reminder-time" error={errors.reminderTime}>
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
        </div>
      </div>

      <StickyBar>
        <Button type="submit" size="lg" className="w-full">
          {mode === "create" ? "Подтвердить создание" : "Сохранить изменения"}
        </Button>
        <div className="mt-1 flex items-center justify-center gap-2">
          <Button type="button" variant="ghost" onClick={handleCancel}>
            Отмена
          </Button>
          {mode === "edit" && existingTask && existingTask.status !== "CANCELLED" ? (
            <Button
              type="button"
              variant="ghost"
              onClick={handleCancelTask}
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
