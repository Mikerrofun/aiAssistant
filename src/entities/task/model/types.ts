export type TaskPriority = "NORMAL" | "URGENT";
export type TaskStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type TaskReminder = "NONE" | "DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM";

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  NORMAL: "Обычный",
  URGENT: "Срочный",
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  IN_PROGRESS: "В работе",
  COMPLETED: "Выполнена",
  CANCELLED: "Отменена",
};

export const TASK_REMINDER_LABELS: Record<TaskReminder, string> = {
  NONE: "Без напоминания",
  DAY_BEFORE: "За день до срока",
  ON_DUE_DATE: "В день задачи",
  CUSTOM: "В указанное время",
};

export interface Task {
  id: string;
  title: string;
  description?: string;
  projectId: string | null;
  dueDate: string;
  dueTime?: string | null;
  dateApproximate?: boolean;
  priority: TaskPriority;
  status: TaskStatus;
  reminder: TaskReminder;
  reminderTime?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskInput {
  title: string;
  description?: string;
  projectId: string;
  dueDate: string;
  dueTime?: string | null;
  dateApproximate?: boolean;
  priority: TaskPriority;
  status: TaskStatus;
  reminder: TaskReminder;
  reminderTime?: string | null;
}

export interface VoiceDraftTask {
  id: string;
  selected: boolean;
  title: string;
  projectId: string | null;
  dueDate: string;
  dueTime?: string | null;
  priority: TaskPriority;
}
