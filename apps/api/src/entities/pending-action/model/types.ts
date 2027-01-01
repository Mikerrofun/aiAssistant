import type { ProjectLifecycle, ProjectPriority } from "@/entities/project/model/types";
import type {
  AgreementStatus,
  ProjectNoteMetadata,
  ProjectNoteType,
} from "@/entities/project-note/model/types";
import type { ReminderDraft } from "@/entities/reminder/model/types";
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

export type SupportedPendingActionType = "task.create" | "reminder.create";

export type PendingActionPayloadByType = {
  "task.create": TaskCreatePayload;
  "reminder.create": ReminderCreatePayload;
};

export type PendingActionPayload = TaskCreatePayload | ReminderCreatePayload;

// Forward-compatible payload contracts for Phase 2 AI tools.
export type ProjectCreatePayload = {
  name: string | null;
  description: string | null;
  profile: string | null;
  parentProjectId: string | null;
  priority: ProjectPriority;
  lifecycle: ProjectLifecycle;
  roleSummary: string | null;
  rules: string | null;
};

export type ProjectNoteCreatePayload = {
  projectId: string | null;
  type: ProjectNoteType;
  title: string | null;
  content: string | null;
  agreementStatus: AgreementStatus | null;
  metadata: ProjectNoteMetadata | null;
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

export type PendingActionRecord = {
  id: string;
  assistantId: string;
  runId: string | null;
  actionType: string;
  payload: Record<string, unknown>;
  status: PendingActionStatus;
  candidates: PendingActionCandidate[];
  clarificationQuestion: string | null;
  resultEntityId: string | null;
  expiresAt: Date;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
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

export type UpdatePendingActionDraftInput = {
  payload: Record<string, unknown>;
  status: "PENDING" | "NEEDS_CLARIFICATION";
  candidates?: PendingActionCandidate[];
  clarificationQuestion: string | null;
};
