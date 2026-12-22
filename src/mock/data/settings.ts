import type { UserSettings } from "@/entities/settings/model/types";

export const MOCK_SETTINGS: UserSettings = {
  userName: "Ольга",
  telegramUsername: "@olga",
  morningSummaryEnabled: true,
  morningSummaryTime: "08:30",
  reminderRule: "DAY_BEFORE",
  overdueControlEnabled: true,
  historyEnabled: true,
  dialogContextTtl: "ONE_HOUR",
  archiveRetention: "ONE_YEAR",
  tempFilesRetention: "THIRTY_DAYS",
};
