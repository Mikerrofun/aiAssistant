export type ReminderKind = "DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM" | "OVERDUE_3_DAYS";
export type ReminderStatus = "PENDING" | "SENT" | "CANCELLED";
export type TaskReminderRuleInput = "NONE" | "DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM";

export type ReminderDraft = {
  kind: TaskReminderRuleInput;
  remindAt?: string | null;
  remindTime?: string | null;
  isApproximate?: boolean;
};

export interface Reminder {
  id: string;
  taskId: string;
  kind: ReminderKind;
  remindAt: string;
  isApproximate: boolean;
  status: ReminderStatus;
  sentAt: string | null;
  createdAt: string;
}

export interface ReminderWithTask extends Reminder {
  taskTitle: string;
  taskDueDate: string | null;
  taskDueTime: string | null;
  taskStatus: "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  projectId: string;
  projectName: string;
  parentProjectId: string | null;
  parentProjectName: string | null;
}

export type UpdateReminderInput = {
  kind?: Exclude<ReminderKind, "OVERDUE_3_DAYS">;
  remindAt?: string | null;
  remindTime?: string | null;
  isApproximate?: boolean;
};
