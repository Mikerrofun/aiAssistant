export type ReminderRule = "DAY_BEFORE" | "ON_DUE_DATE";
export type ContextTtlPreset = 60 | 180 | 300 | 480;
export type ContextTtlMinutes = 0 | ContextTtlPreset;
export type ArchiveRetention = "SIX_MONTHS" | "ONE_YEAR" | "FOREVER";
export type TempFilesRetention = "SEVEN_DAYS" | "THIRTY_DAYS" | "NINETY_DAYS";

export const CONTEXT_TTL_DISABLED = 0 as const;
export const DEFAULT_CONTEXT_TTL_MINUTES: ContextTtlPreset = 180;

export const CONTEXT_TTL_OPTIONS: { value: ContextTtlPreset; label: string }[] = [
  { value: 60, label: "1 час" },
  { value: 180, label: "3 часа" },
  { value: 300, label: "5 часов" },
  { value: 480, label: "8 часов" },
];

export const CONTEXT_TTL_LABELS: Record<ContextTtlMinutes, string> = {
  0: "Выключена",
  60: "1 час",
  180: "3 часа",
  300: "5 часов",
  480: "8 часов",
};

export const REMINDER_RULE_LABELS: Record<ReminderRule, string> = {
  DAY_BEFORE: "За день до даты",
  ON_DUE_DATE: "В день задачи",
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
  morningSummaryEnabled: boolean;
  morningSummaryTime: string;
  reminderRule: ReminderRule;
  overdueControlEnabled: boolean;
  historyEnabled: boolean;
  archiveRetention: ArchiveRetention;
  tempFilesRetention: TempFilesRetention;
}
