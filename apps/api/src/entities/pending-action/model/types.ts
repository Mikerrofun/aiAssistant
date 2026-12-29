import type { TaskPriority } from "@/entities/task/model/types";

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
  dueDate: string | null;
  dueTime: string | null;
  dateApproximate: boolean;
  priority: TaskPriority;
  missingFields: TaskMissingField[];
  warnings: TaskDuplicateWarning[];
};

export type ProjectCandidateConfidence = "high" | "medium" | "low";

export type PendingActionCandidate =
  | {
      kind: "project";
      projectId: string;
      name: string;
      confidence: ProjectCandidateConfidence;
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

export type CreatePendingActionInput = {
  assistantId: string;
  runId: string;
  actionType: string;
  status: PendingActionStatus;
  payload: Record<string, unknown>;
  candidates: PendingActionCandidate[];
  clarificationQuestion: string | null;
  expiresAt: Date;
};
