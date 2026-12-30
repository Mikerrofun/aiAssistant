import type { CSSProperties } from "react";
import Link from "next/link";
import { Clock, FolderTree, UserCheck } from "lucide-react";
import { formatReminderShortDateTime } from "@/entities/reminder/model/config";
import { Checkbox } from "@/shared/ui/checkbox";
import { Chip } from "@/shared/ui/chip";
import { cn } from "@/shared/lib/cn";
import { describeDueDate, formatLongDate } from "@/shared/lib/date";
import type { Task } from "../model/types";

export interface TaskItemProps {
  task: Task;
  projectName?: string | null;
  subprojectName?: string | null;
  context?: "home" | "project" | "summary";
  metaOverride?: string;
  todayKey?: string;
  onToggle?: (id: string) => void;
  href?: string;
  style?: CSSProperties;
}

export function TaskItem({
  task,
  projectName,
  subprojectName,
  context = "project",
  metaOverride,
  todayKey,
  onToggle,
  href,
  style,
}: TaskItemProps) {
  const completed = task.status === "COMPLETED";
  const cancelled = task.status === "CANCELLED";
  const inactive = completed || cancelled;
  const due = task.dueDate ? describeDueDate(task.dueDate, todayKey) : null;
  const showUrgent = task.priority === "URGENT" && !inactive;

  let metaText = metaOverride ?? "";
  let metaDestructive = false;

  if (!metaOverride) {
    const parts: string[] = [];
    if (context === "home") {
      if (task.dueTime) parts.push(task.dueTime);
      parts.push(projectName ?? "Без проекта");
    } else if (context === "project") {
      if (!due || !task.dueDate) {
        parts.push("Без срока");
      } else if (due.tone === "overdue" && !inactive) {
        metaDestructive = true;
        parts.push("Просрочено", formatLongDate(task.dueDate));
      } else {
        parts.push(task.dateApproximate ? `~ ${due.label}` : due.label);
        if (task.dueTime) parts.push(task.dueTime);
      }
    } else {
      parts.push(task.dueTime ?? "Без времени");
    }
    metaText = parts.join(" · ");
  }

  const nextReminder = !inactive
    ? (task.reminders ?? []).find((item) => item.status === "PENDING") ?? null
    : null;
  const reminderText = nextReminder
    ? `Напоминание: ${formatReminderShortDateTime(nextReminder.remindAt)}${nextReminder.isApproximate ? " (~)" : ""}`
    : null;

  const assigneeLabel =
    task.assignee && task.assignee.trim().toLowerCase() !== "ольга" ? task.assignee.trim() : null;

  const body = (
    <div className="flex min-w-0 flex-1 items-start justify-between gap-2.5">
      <div className="min-w-0">
        <p
          className={cn(
            "text-[15px] font-semibold leading-snug text-foreground text-pretty",
            completed && "text-muted-foreground line-through",
            cancelled && "text-muted-foreground line-through",
          )}
        >
          {task.title}
        </p>
        <p
          className={cn(
            "mt-1 text-[13px] leading-snug",
            metaDestructive ? "font-medium text-destructive" : "text-muted-foreground",
          )}
        >
          {metaText}
          {task.dateApproximate && context === "summary" ? " · ~ ориентировочно" : ""}
        </p>

        {subprojectName || assigneeLabel || reminderText ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {subprojectName ? (
              <Chip tone="primary">
                <FolderTree className="size-3" aria-hidden="true" />
                {subprojectName}
              </Chip>
            ) : null}
            {assigneeLabel ? (
              <Chip tone="neutral">
                <UserCheck className="size-3" aria-hidden="true" />
                {assigneeLabel}
              </Chip>
            ) : null}
            {reminderText ? (
              <Chip tone="outline">
                <Clock className="size-3" aria-hidden="true" />
                {reminderText}
              </Chip>
            ) : null}
          </div>
        ) : null}
      </div>
      {showUrgent ? (
        <Chip tone="destructive" className="mt-0.5 shrink-0">
          Срочно
        </Chip>
      ) : null}
    </div>
  );

  return (
    <div
      style={style}
      className={cn(
        "reveal-item flex items-start gap-3 px-4 py-3.5 transition-colors duration-200",
        href && "hover:bg-secondary/30",
      )}
    >
      <Checkbox
        checked={completed}
        disabled={cancelled}
        onCheckedChange={() => onToggle?.(task.id)}
        label={
          completed
            ? `Возобновить задачу «${task.title}»`
            : `Отметить задачу «${task.title}» выполненной`
        }
        className="mt-0.5"
      />
      {href && !inactive ? (
        <Link
          href={href}
          className="min-w-0 flex-1 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {body}
        </Link>
      ) : (
        body
      )}
    </div>
  );
}
