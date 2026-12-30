import { apiRequest } from "@/shared/api/http";

export interface UserNotificationSettingsDto {
  dailySummaryEnabled: boolean;
  dailySummaryTime: string;
  timezone: string;
  notificationsEnabled: boolean;
}

export async function fetchUserSettingsApi(): Promise<UserNotificationSettingsDto> {
  return apiRequest<UserNotificationSettingsDto>("/api/user/settings");
}

export async function updateUserSettingsApi(
  patch: Partial<Pick<UserNotificationSettingsDto, "dailySummaryEnabled" | "dailySummaryTime">>,
): Promise<UserNotificationSettingsDto> {
  return apiRequest<UserNotificationSettingsDto>("/api/user/settings", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}
