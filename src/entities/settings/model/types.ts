export type ReminderRule = "DAY_BEFORE" | "ON_DUE_DATE";
export type DialogContextTtl = "THIRTY_MIN" | "ONE_HOUR" | "THREE_HOURS";
export type ArchiveRetention = "SIX_MONTHS" | "ONE_YEAR" | "FOREVER";
export type TempFilesRetention = "SEVEN_DAYS" | "THIRTY_DAYS" | "NINETY_DAYS";

export const REMINDER_RULE_LABELS: Record<ReminderRule, string> = {
  DAY_BEFORE: "За день до даты",
  ON_DUE_DATE: "В день задачи",
};

export const DIALOG_CONTEXT_LABELS: Record<DialogContextTtl, string> = {
  THIRTY_MIN: "30 минут",
  ONE_HOUR: "1 час",
  THREE_HOURS: "3 часа",
};

export const ARCHIVE_RETENTION_LABELS: Record<ArchiveRetention, string> = {
  SIX_MONTHS: "6 месяцев",
  ONE_YEAR: "1 год",
  FOREVER: "Бессрочно",
};

export const TEMP_FILES_RETENTION_LABELS: Record<TempFilesRetention, string> = {
  SEVEN_DAYS: "7 дней",
  THIRTY_DAYS: "30 дней",
  NINETY_DAYS: "90 дней",
};

export interface UserSettings {
  userName: string;
  telegramUsername: string;
  timezone: string;
  morningSummaryEnabled: boolean;
  morningSummaryTime: string;
  reminderRule: ReminderRule;
  overdueControlEnabled: boolean;
  historyEnabled: boolean;
  dialogContextTtl: DialogContextTtl;
  archiveRetention: ArchiveRetention;
  tempFilesRetention: TempFilesRetention;
}
