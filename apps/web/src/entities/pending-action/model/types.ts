import type { Reminder, ReminderDraft } from "@/entities/reminder/model/types";
import type { Task, TaskPriority } from "@/entities/task/model/types";

export type PendingActionStatus =
  | "NEEDS_CLARIFICATION"
  | "PENDING"
  | "APPLIED"
  | "CANCELLED"
  | "EXPIRED";

export type TaskMissingField = "title" | "projectId" | "dueDate";

export type TaskDuplicateWarning = {
  code: "similar_task_found";
  message: string;
  taskId: string;
  taskTitle: string;
  taskDueDate: string | null;
  sameOrNearDate: boolean;
};

export type TaskCreatePayload = {
  title: string | null;
  description: string | null;
  projectId: string | null;
  projectName: string | null;
  parentProjectId: string | null;
  parentProjectName: string | null;
  owner: string | null;
  assignee: string | null;
  nextStep: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dateApproximate: boolean;
  priority: TaskPriority;
  reminder?: ReminderDraft | null;
  missingFields: TaskMissingField[];
  warnings: TaskDuplicateWarning[];
};

export type ReminderCreateOperation = "create" | "replace";

export type ReminderCreatePayload = {
  taskId: string | null;
  taskTitle: string | null;
  taskDueDate: string | null;
  taskDueTime: string | null;
  projectId: string | null;
  projectName: string | null;
  parentProjectId: string | null;
  parentProjectName: string | null;
  reminder: ReminderDraft | null;
  resolvedRemindAt: string | null;
  isApproximate: boolean;
  operation: ReminderCreateOperation;
  existingReminderId: string | null;
  existingRemindAt: string | null;
  usedDefaultTime: boolean;
};

export type PendingActionCandidate =
  | {
      kind: "project";
      projectId: string;
      name: string;
      confidence: "high" | "medium" | "low";
      reason: string;
    }
  | {
      kind: "similar_task";
      taskId: string;
      projectId: string;
      title: string;
      dueDate: string | null;
      score: number;
      sameOrNearDate: boolean;
    }
  | {
      kind: "target_task";
      taskId: string;
      projectId: string;
      projectName: string;
      parentProjectName: string | null;
      title: string;
      dueDate: string | null;
      dueTime: string | null;
      score: number;
      existingRemindAt: string | null;
    };

interface BasePendingAction {
  id: string;
  assistantId: string;
  runId: string | null;
  status: PendingActionStatus;
  candidates: PendingActionCandidate[];
  clarificationQuestion: string | null;
  resultEntityId: string | null;
  expiresAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskCreatePendingAction extends BasePendingAction {
  actionType: "task.create";
  payload: TaskCreatePayload;
}

export interface ReminderCreatePendingAction extends BasePendingAction {
  actionType: "reminder.create";
  payload: ReminderCreatePayload;
}

export type PendingAction = TaskCreatePendingAction | ReminderCreatePendingAction;

export type PatchPendingActionInput = Partial<{
  title: string | null;
  description: string | null;
  projectId: string | null;
  taskId: string | null;
  owner: string | null;
  assignee: string | null;
  nextStep: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dateApproximate: boolean;
  priority: TaskPriority;
  reminder: ReminderDraft | null;
}>;

export type ConfirmedReminderResponse = {
  reminder: Reminder;
  taskId: string;
  taskTitle: string;
  replacedReminderId: string | null;
  reminders: Reminder[];
};

export type ConfirmPendingActionResponse = {
  pendingAction: PendingAction;
  createdEntity: Task | null;
  createdReminder?: ConfirmedReminderResponse | null;
};

export const MISSING_FIELD_LABELS: Record<TaskMissingField, string> = {
  title: "Название",
  projectId: "Проект",
  dueDate: "Срок",
};
