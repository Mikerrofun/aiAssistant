import type { ReminderDraft } from "@/entities/reminder/model/types";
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
    };

export interface PendingAction {
  id: string;
  assistantId: string;
  runId: string | null;
  actionType: string;
  payload: TaskCreatePayload;
  status: PendingActionStatus;
  candidates: PendingActionCandidate[];
  clarificationQuestion: string | null;
  resultEntityId: string | null;
  expiresAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PatchPendingActionInput = Partial<{
  title: string | null;
  description: string | null;
  projectId: string | null;
  owner: string | null;
  assignee: string | null;
  nextStep: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dateApproximate: boolean;
  priority: TaskPriority;
  reminder: ReminderDraft | null;
}>;

export type ConfirmPendingActionResponse = {
  pendingAction: PendingAction;
  createdEntity: Task | null;
};

export const MISSING_FIELD_LABELS: Record<TaskMissingField, string> = {
  title: "Название",
  projectId: "Проект",
  dueDate: "Срок",
};
