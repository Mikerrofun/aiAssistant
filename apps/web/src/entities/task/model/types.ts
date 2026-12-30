import type { ProjectPriority } from "@/entities/project/model/types";
import type { Reminder, ReminderDraft } from "@/entities/reminder/model/types";

export type TaskPriority = "NORMAL" | "URGENT";
export type TaskStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  NORMAL: "Обычный",
  URGENT: "Срочный",
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  IN_PROGRESS: "В работе",
  COMPLETED: "Выполнена",
  CANCELLED: "Отменена",
};

export interface Task {
  id: string;
  title: string;
  description?: string | null;
  projectId: string | null;
  projectName?: string | null;
  projectPriority?: ProjectPriority | null;
  parentProjectId?: string | null;
  parentProjectName?: string | null;
  parentProjectPriority?: ProjectPriority | null;
  owner?: string | null;
  assignee?: string | null;
  nextStep?: string | null;
  dueDate: string | null;
  dueTime?: string | null;
  dateApproximate?: boolean;
  priority: TaskPriority;
  status: TaskStatus;
  reminders?: Reminder[];
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskInput {
  title: string;
  description?: string | null;
  projectId: string;
  owner?: string | null;
  assignee?: string | null;
  nextStep?: string | null;
  dueDate: string | null;
  dueTime?: string | null;
  dateApproximate?: boolean;
  priority: TaskPriority;
  status: TaskStatus;
  reminder?: ReminderDraft | null;
}
