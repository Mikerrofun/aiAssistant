export type UserSettingsResponse = {
  dailySummaryEnabled: boolean;
  dailySummaryTime: string;
  timezone: string;
  notificationsEnabled: boolean;
};

export type UpdateUserSettingsInput = {
  dailySummaryEnabled?: boolean;
  dailySummaryTime?: string;
  timezone?: string;
  notificationsEnabled?: boolean;
};
