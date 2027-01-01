"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  Clock,
  Folder,
  Loader2,
  Pencil,
  User,
  UserCheck,
  X,
} from "lucide-react";
import {
  MISSING_FIELD_LABELS,
  type PendingAction,
  type ReminderCreatePendingAction,
  type TaskCreatePendingAction,
  type TaskMissingField,
} from "@/entities/pending-action/model/types";
import {
  formatReminderShortDateTime,
  REMINDER_KIND_LABELS,
  resolvePendingReminderPreview,
} from "@/entities/reminder/model/config";
import { formatLongDate } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/chip";

function isExpiredAction(action: PendingAction): boolean {
  if (action.status === "EXPIRED") return true;
  return Date.parse(action.expiresAt) <= Date.now();
}

function ReminderActionCard({
  action,
  busy,
  error,
  onConfirm,
  onEdit,
  onCancel,
  onQuickSelectTask,
  onDismissExpired,
}: {
  action: ReminderCreatePendingAction;
  busy: boolean;
  error?: string | null;
  onConfirm: () => void;
  onEdit: (cardElement?: HTMLElement | null) => void;
  onCancel: () => void;
  onQuickSelectTask?: (taskId: string) => void;
  onDismissExpired: () => void;
}) {
  const payload = action.payload;
  const expired = isExpiredAction(action);
  const needsClarification = !expired && (action.status === "NEEDS_CLARIFICATION" || !payload.taskId);
  const taskCandidates = action.candidates.filter((c) => c.kind === "target_task");
  const isReplace = payload.operation === "replace" && Boolean(payload.existingRemindAt);

  const projectDisplay = payload.projectName
    ? payload.parentProjectName
      ? `${payload.parentProjectName} · ${payload.projectName}`
      : payload.projectName
    : null;

  const newRemindTimeLabel = payload.resolvedRemindAt
    ? formatReminderShortDateTime(payload.resolvedRemindAt)
    : null;
  const oldRemindTimeLabel = payload.existingRemindAt
    ? formatReminderShortDateTime(payload.existingRemindAt)
    : null;

  const handleEditClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    const cardEl = event.currentTarget.closest("[data-pending-action-card]") as HTMLElement | null;
    cardEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    onEdit(cardEl);
  };

  return (
    <Card
      data-pending-action-card={action.id}
      className={
        expired
          ? "scroll-mt-4 space-y-3 border-border bg-secondary/40 p-4 opacity-85"
          : needsClarification
            ? "scroll-mt-4 space-y-3 border-amber-300/80 bg-card p-4"
            : isReplace
              ? "scroll-mt-4 space-y-3 border-amber-300/80 bg-card p-4"
              : "scroll-mt-4 space-y-3 border-primary/25 bg-card p-4"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {expired ? (
            <Chip tone="neutral">Срок действия истёк</Chip>
          ) : needsClarification ? (
            <Chip tone="outline" className="border-amber-300 bg-amber-50 text-amber-800">
              Нужно уточнить
            </Chip>
          ) : isReplace ? (
            <Chip tone="outline" className="border-amber-300 bg-amber-50 text-amber-900">
              Замена напоминания
            </Chip>
          ) : (
            <Chip tone="primary">Напоминание</Chip>
          )}
        </div>
        {expired ? (
          <button
            type="button"
            onClick={onDismissExpired}
            aria-label="Скрыть просроченное действие"
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {needsClarification ? (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-[13px] text-amber-950">
          <p className="font-medium leading-snug">
            {action.clarificationQuestion || "Уточните, к какой задаче поставить напоминание."}
          </p>
        </div>
      ) : null}

      <div className="space-y-2">
        {payload.taskId && payload.taskTitle ? (
          <h3 className="font-display text-[16px] font-bold leading-snug text-foreground text-pretty">
            <Link
              href={`/tasks/${payload.taskId}`}
              className="transition-colors hover:text-primary hover:underline"
            >
              {payload.taskTitle}
            </Link>
          </h3>
        ) : (
          <h3 className="font-display text-[16px] font-bold leading-snug text-foreground">
            <button
              type="button"
              onClick={handleEditClick}
              className="text-left text-amber-700 underline decoration-dashed underline-offset-2"
            >
              Выберите задачу для напоминания
            </button>
          </h3>
        )}

        {(projectDisplay || payload.taskDueDate) ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted-foreground">
            {projectDisplay ? (
              <span className="inline-flex items-center gap-1.5">
                <Folder className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="font-medium text-foreground">{projectDisplay}</span>
              </span>
            ) : null}
            {payload.taskDueDate ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="font-medium text-foreground">
                  {formatLongDate(payload.taskDueDate)}
                  {payload.taskDueTime ? ` · ${payload.taskDueTime}` : ""}
                </span>
              </span>
            ) : null}
          </div>
        ) : null}

        {isReplace && oldRemindTimeLabel && newRemindTimeLabel ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/75 px-3 py-2 text-[12px] text-amber-950">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
            <div className="min-w-0 leading-snug">
              <p className="font-semibold">Существующее напоминание будет заменено</p>
              <p className="mt-0.5 text-amber-900">
                {oldRemindTimeLabel} → {newRemindTimeLabel}
                {payload.isApproximate ? " (~)" : ""}
              </p>
            </div>
          </div>
        ) : newRemindTimeLabel ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip
              tone="outline"
              className="border-primary/25 bg-primary-soft/40 text-primary-soft-foreground"
            >
              <Bell className="size-3" aria-hidden="true" />
              {[
                `Напоминание: ${newRemindTimeLabel}`,
                payload.reminder && payload.reminder.kind !== "NONE"
                  ? REMINDER_KIND_LABELS[payload.reminder.kind]
                  : null,
                payload.isApproximate ? "приблизительно" : null,
                payload.usedDefaultTime ? "по умолчанию" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Chip>
          </div>
        ) : null}
      </div>

      {!expired && !payload.taskId && taskCandidates.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[12px] font-medium text-muted-foreground">
            Подходящие задачи:
          </p>
          <div className="space-y-1.5">
            {taskCandidates.map((candidate) => {
              const candProject = candidate.parentProjectName
                ? `${candidate.parentProjectName} · ${candidate.projectName}`
                : candidate.projectName;
              return (
                <button
                  key={candidate.taskId}
                  type="button"
                  disabled={busy}
                  onClick={() => onQuickSelectTask?.(candidate.taskId)}
                  className="flex w-full flex-col items-start gap-0.5 rounded-xl border border-primary/25 bg-primary-soft/45 px-3 py-2 text-left transition-colors hover:bg-primary-soft disabled:opacity-50"
                >
                  <span className="text-[13px] font-semibold text-foreground">
                    {candidate.title}
                  </span>
                  <span className="text-[12px] text-muted-foreground">
                    {[
                      candProject,
                      candidate.dueDate
                        ? `срок: ${formatLongDate(candidate.dueDate)}${candidate.dueTime ? ` · ${candidate.dueTime}` : ""}`
                        : null,
                      candidate.existingRemindAt
                        ? `есть напоминание: ${formatReminderShortDateTime(candidate.existingRemindAt)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-[12px] font-medium text-destructive">
          {error}
        </p>
      ) : null}

      {expired ? (
        <div className="flex items-center justify-between gap-2 pt-1 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden="true" />
            Действие старше 12 часов
          </span>
          <Button size="sm" variant="secondary" onClick={onDismissExpired}>
            Скрыть
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2 pt-1">
          <Button
            size="sm"
            variant="primary"
            className="flex-1"
            disabled={busy || needsClarification}
            onClick={onConfirm}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="size-4" aria-hidden="true" />
            )}
            {isReplace ? "Заменить" : "Подтвердить"}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={handleEditClick}>
            <Pencil className="size-3.5" aria-hidden="true" />
            Изменить
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={onCancel}
            aria-label="Отменить действие"
            className="px-2.5 text-muted-foreground hover:text-destructive"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </Card>
  );
}

function TaskActionCard({
  action,
  busy,
  error,
  onConfirm,
  onEdit,
  onCancel,
  onQuickSelectProject,
  onDismissExpired,
}: {
  action: TaskCreatePendingAction;
  busy: boolean;
  error?: string | null;
  onConfirm: () => void;
  onEdit: (cardElement?: HTMLElement | null) => void;
  onCancel: () => void;
  onQuickSelectProject: (projectId: string) => void;
  onDismissExpired: () => void;
}) {
  const payload = action.payload;
  const expired = isExpiredAction(action);
  const missingFields: TaskMissingField[] = Array.isArray(payload.missingFields)
    ? payload.missingFields
    : [];
  const needsClarification = !expired && (action.status === "NEEDS_CLARIFICATION" || missingFields.length > 0);
  const projectCandidates = action.candidates.filter((c) => c.kind === "project");
  const warnings = Array.isArray(payload.warnings) ? payload.warnings : [];

  const projectDisplay = payload.projectName
    ? payload.parentProjectName
      ? `${payload.parentProjectName} · ${payload.projectName}`
      : payload.projectName
    : null;

  const ownerDisplay = payload.owner?.trim() || "Ольга";
  const assigneeDisplay = payload.assignee?.trim() || "Ольга";
  const reminderPreview = resolvePendingReminderPreview({
    reminder: payload.reminder,
    dueDate: payload.dueDate,
    dueTime: payload.dueTime,
  });

  const handleEditClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    const cardEl = event.currentTarget.closest("[data-pending-action-card]") as HTMLElement | null;
    cardEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    onEdit(cardEl);
  };

  return (
    <Card
      data-pending-action-card={action.id}
      className={
        expired
          ? "scroll-mt-4 space-y-3 border-border bg-secondary/40 p-4 opacity-85"
          : needsClarification
            ? "scroll-mt-4 space-y-3 border-amber-300/80 bg-card p-4"
            : "scroll-mt-4 space-y-3 border-primary/25 bg-card p-4"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {expired ? (
            <Chip tone="neutral">Срок действия истёк</Chip>
          ) : needsClarification ? (
            <Chip tone="outline" className="border-amber-300 bg-amber-50 text-amber-800">
              Нужно уточнить
            </Chip>
          ) : (
            <Chip tone="primary">Готово к сохранению</Chip>
          )}
          {payload.priority === "URGENT" ? <Chip tone="destructive">Срочно</Chip> : null}
        </div>
        {expired ? (
          <button
            type="button"
            onClick={onDismissExpired}
            aria-label="Скрыть просроченное действие"
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {needsClarification ? (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-[13px] text-amber-950">
          <p className="font-medium leading-snug">
            {action.clarificationQuestion || "Заполните недостающие поля перед сохранением задачи."}
          </p>
          {missingFields.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-amber-800">Не хватает:</span>
              {missingFields.map((field) => (
                <button
                  key={field}
                  type="button"
                  onClick={handleEditClick}
                  disabled={busy}
                  className="inline-flex items-center rounded-full border border-amber-300 bg-card px-2.5 py-0.5 text-[12px] font-semibold text-amber-900 transition-colors hover:bg-amber-100"
                >
                  {MISSING_FIELD_LABELS[field]}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <h3 className="font-display text-[16px] font-bold leading-snug text-foreground text-pretty">
          {payload.title || (
            <button
              type="button"
              onClick={handleEditClick}
              className="text-left text-amber-700 underline decoration-dashed underline-offset-2"
            >
              Укажите название задачи
            </button>
          )}
        </h3>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Folder className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            {projectDisplay ? (
              <span className="font-medium text-foreground">{projectDisplay}</span>
            ) : (
              <button
                type="button"
                onClick={handleEditClick}
                className="font-medium text-amber-700 underline decoration-dashed underline-offset-2"
              >
                Выберите проект
              </button>
            )}
          </span>

          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            {payload.dueDate ? (
              <span className="font-medium text-foreground">
                {formatLongDate(payload.dueDate)}
                {payload.dueTime ? ` · ${payload.dueTime}` : ""}
                {payload.dateApproximate ? " (~ ориентировочно)" : ""}
              </span>
            ) : (
              <button
                type="button"
                onClick={handleEditClick}
                className="font-medium text-amber-700 underline decoration-dashed underline-offset-2"
              >
                Укажите срок
              </button>
            )}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl bg-secondary/55 px-3 py-2 text-[12px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <User className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Владелец:</span>
            <span className="truncate font-semibold text-foreground">{ownerDisplay}</span>
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <UserCheck className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Исполнитель:</span>
            <span className="truncate font-semibold text-foreground">{assigneeDisplay}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {reminderPreview ? (
            reminderPreview.willCreate ? (
              <Chip
                tone="outline"
                className="border-primary/25 bg-primary-soft/40 text-primary-soft-foreground"
              >
                <Bell className="size-3" aria-hidden="true" />
                {[
                  `Напоминание: ${formatReminderShortDateTime(reminderPreview.remindAtIso)}`,
                  REMINDER_KIND_LABELS[reminderPreview.kind],
                  reminderPreview.isApproximate ? "приблизительно" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Chip>
            ) : (
              <Chip
                tone="outline"
                className="border-amber-300 bg-amber-50 text-amber-900"
              >
                <AlertTriangle className="size-3 text-amber-600" aria-hidden="true" />
                {REMINDER_KIND_LABELS[reminderPreview.kind]} · {reminderPreview.reason}
              </Chip>
            )
          ) : (
            <Chip tone="neutral">
              <Bell className="size-3 opacity-60" aria-hidden="true" />
              Без напоминания
            </Chip>
          )}
        </div>

        {payload.nextStep ? (
          <div className="flex items-start gap-1.5 text-[13px] text-foreground">
            <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <p className="min-w-0 leading-snug">
              <span className="font-medium text-muted-foreground">Следующий шаг: </span>
              {payload.nextStep}
            </p>
          </div>
        ) : null}

        {payload.description ? (
          <p className="text-[13px] leading-relaxed text-muted-foreground text-pretty">
            {payload.description}
          </p>
        ) : null}
      </div>

      {!expired && !payload.projectId && projectCandidates.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[12px] font-medium text-muted-foreground">
            Быстрый выбор проекта:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {projectCandidates.map((candidate) => (
              <button
                key={candidate.projectId}
                type="button"
                disabled={busy}
                onClick={() => onQuickSelectProject(candidate.projectId)}
                className="inline-flex items-center gap-1 rounded-xl border border-primary/30 bg-primary-soft/60 px-2.5 py-1.5 text-[12px] font-semibold text-primary-soft-foreground transition-colors hover:bg-primary-soft disabled:opacity-50"
              >
                <Folder className="size-3.5 shrink-0" aria-hidden="true" />
                {candidate.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {warnings.length > 0 ? (
        <div className="space-y-1 rounded-xl border border-amber-200/90 bg-amber-50/60 px-3 py-2 text-[12px] text-amber-900">
          {warnings.map((warning) => (
            <div key={warning.taskId} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
              <span className="leading-snug">{warning.message}</span>
            </div>
          ))}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-[12px] font-medium text-destructive">
          {error}
        </p>
      ) : null}

      {expired ? (
        <div className="flex items-center justify-between gap-2 pt-1 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden="true" />
            Действие старше 12 часов
          </span>
          <Button size="sm" variant="secondary" onClick={onDismissExpired}>
            Скрыть
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2 pt-1">
          <Button
            size="sm"
            variant="primary"
            className="flex-1"
            disabled={busy || needsClarification}
            onClick={onConfirm}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="size-4" aria-hidden="true" />
            )}
            Подтвердить
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={handleEditClick}>
            <Pencil className="size-3.5" aria-hidden="true" />
            Изменить
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={onCancel}
            aria-label="Отменить действие"
            className="px-2.5 text-muted-foreground hover:text-destructive"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </Card>
  );
}

export function PendingActionCard({
  action,
  busy,
  error,
  onConfirm,
  onEdit,
  onCancel,
  onQuickSelectProject,
  onQuickSelectTask,
  onDismissExpired,
}: {
  action: PendingAction;
  busy: boolean;
  error?: string | null;
  onConfirm: () => void;
  onEdit: (cardElement?: HTMLElement | null) => void;
  onCancel: () => void;
  onQuickSelectProject: (projectId: string) => void;
  onQuickSelectTask?: (taskId: string) => void;
  onDismissExpired: () => void;
}) {
  if (action.actionType === "reminder.create") {
    return (
      <ReminderActionCard
        action={action}
        busy={busy}
        error={error}
        onConfirm={onConfirm}
        onEdit={onEdit}
        onCancel={onCancel}
        onQuickSelectTask={onQuickSelectTask}
        onDismissExpired={onDismissExpired}
      />
    );
  }

  return (
    <TaskActionCard
      action={action}
      busy={busy}
      error={error}
      onConfirm={onConfirm}
      onEdit={onEdit}
      onCancel={onCancel}
      onQuickSelectProject={onQuickSelectProject}
      onDismissExpired={onDismissExpired}
    />
  );
}
