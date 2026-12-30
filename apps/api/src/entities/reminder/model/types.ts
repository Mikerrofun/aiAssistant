export type ReminderKind = "DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM" | "OVERDUE_3_DAYS";
export type ReminderStatus = "PENDING" | "SENT" | "CANCELLED";
export type TaskReminderRuleInput = "NONE" | "DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM";

export type ReminderDraft = {
  kind: TaskReminderRuleInput;
  remindAt?: string | null;
  remindTime?: string | null;
  isApproximate?: boolean;
};

export type ComputedRemindAt = {
  kind: Exclude<ReminderKind, "OVERDUE_3_DAYS">;
  remindAt: Date;
  isApproximate: boolean;
};

export type ComputeRemindAtInput = {
  draft: ReminderDraft | null | undefined;
  dueDate: string | null | undefined;
  dueTime: string | null | undefined;
  now?: Date;
  timezone?: string;
  defaultTime?: string;
  fallbackHours?: number;
};

export type ReminderRecord = {
  id: string;
  taskId: string;
  kind: ReminderKind;
  remindAt: Date;
  isApproximate: boolean;
  status: ReminderStatus;
  sentAt: Date | null;
  createdAt: Date;
};

export type ReminderWithTaskRecord = ReminderRecord & {
  taskTitle: string;
  taskDueDate: string | null;
  taskDueTime: string | null;
  taskStatus: "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  projectId: string;
  projectName: string;
  parentProjectId: string | null;
  parentProjectName: string | null;
};

export type CreateReminderInput = {
  taskId: string;
  kind: ReminderKind;
  remindAt: Date;
  isApproximate?: boolean;
  status?: ReminderStatus;
};

export type UpdateReminderInput = {
  kind?: ReminderKind;
  remindAt?: Date;
  isApproximate?: boolean;
};

export type ListRemindersFilter = {
  taskId?: string;
  status?: ReminderStatus;
};
