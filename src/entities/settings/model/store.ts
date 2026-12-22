import { create } from "zustand";
import type { UserSettings } from "./types";

const INITIAL_SETTINGS: UserSettings = {
  userName: "Ольга",
  telegramUsername: "@olga",
  timezone: "Europe/Moscow",
  morningSummaryEnabled: true,
  morningSummaryTime: "08:30",
  reminderRule: "DAY_BEFORE",
  overdueControlEnabled: true,
  historyEnabled: true,
  dialogContextTtl: "ONE_HOUR",
  archiveRetention: "ONE_YEAR",
  tempFilesRetention: "THIRTY_DAYS",
};

interface SettingsState extends UserSettings {
  updateSettings: (patch: Partial<UserSettings>) => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  ...INITIAL_SETTINGS,
  updateSettings: (patch) => set(patch),
}));
