import { asc, desc, eq } from "drizzle-orm";
import type { DbExecutor } from "@/entities/assistant-context/api/assistant-context.repository";
import { normalizeDbTime } from "@/entities/task/api/tasks.repository";
import { getDb } from "@/shared/db/client";
import { users, userSettings } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import type { UpdateUserSettingsInput, UserSettingsResponse } from "../model/types";

export const DEFAULT_USER_TIMEZONE = "Europe/Moscow";
export const DEFAULT_DAILY_SUMMARY_TIME = "08:00";

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

function toResponse(row?: typeof userSettings.$inferSelect | null): UserSettingsResponse {
  const timezone =
    row?.timezone && isValidTimeZone(row.timezone) ? row.timezone : DEFAULT_USER_TIMEZONE;
  return {
    dailySummaryEnabled: row?.dailySummaryEnabled ?? true,
    dailySummaryTime: normalizeDbTime(row?.dailySummaryTime) ?? DEFAULT_DAILY_SUMMARY_TIME,
    timezone,
    notificationsEnabled: row?.notificationsEnabled ?? true,
  };
}

async function getPrimaryActiveUserId(executor: DbExecutor): Promise<string | null> {
  const [row] = await executor
    .select({ id: users.id })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.createdAt), asc(users.id))
    .limit(1);
  return row?.id ?? null;
}

export const userSettingsRepository = {
  async getTimezone(fallback = DEFAULT_USER_TIMEZONE): Promise<string> {
    try {
      const [row] = await getDb()
        .select({ timezone: userSettings.timezone })
        .from(userSettings)
        .orderBy(desc(userSettings.updatedAt))
        .limit(1);

      const candidate = row?.timezone?.trim();
      if (candidate && isValidTimeZone(candidate)) {
        return candidate;
      }
    } catch {
      // Fallback to default timezone if user_settings cannot be read.
    }
    return fallback;
  },

  async getForPrimaryUser(executor: DbExecutor = getDb()): Promise<UserSettingsResponse> {
    const userId = await getPrimaryActiveUserId(executor);
    if (!userId) {
      return toResponse(null);
    }

    const [row] = await executor
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);

    return toResponse(row);
  },

  async updateForPrimaryUser(
    patch: UpdateUserSettingsInput,
    executor: DbExecutor = getDb(),
  ): Promise<UserSettingsResponse> {
    const userId = await getPrimaryActiveUserId(executor);
    if (!userId) {
      throw new AppError("user_not_configured", 503, "Пользователь не настроен");
    }

    if (patch.timezone !== undefined && !isValidTimeZone(patch.timezone)) {
      throw new AppError("invalid_timezone", 400, "Некорректный часовой пояс");
    }

    const [existing] = await executor
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);

    const now = new Date();
    const nextDailySummaryTime =
      patch.dailySummaryTime !== undefined
        ? normalizeDbTime(patch.dailySummaryTime)
        : (normalizeDbTime(existing?.dailySummaryTime) ?? DEFAULT_DAILY_SUMMARY_TIME);

    if (!nextDailySummaryTime) {
      throw new AppError("invalid_time", 400, "Некорректное время (ожидается HH:mm)");
    }

    const values = {
      userId,
      timezone: patch.timezone ?? existing?.timezone ?? DEFAULT_USER_TIMEZONE,
      dailySummaryEnabled: patch.dailySummaryEnabled ?? existing?.dailySummaryEnabled ?? true,
      dailySummaryTime: `${nextDailySummaryTime}:00`,
      notificationsEnabled: patch.notificationsEnabled ?? existing?.notificationsEnabled ?? true,
      updatedAt: now,
    };

    if (!existing) {
      const [inserted] = await executor
        .insert(userSettings)
        .values(values)
        .returning();
      return toResponse(inserted);
    }

    const [updated] = await executor
      .update(userSettings)
      .set({
        timezone: values.timezone,
        dailySummaryEnabled: values.dailySummaryEnabled,
        dailySummaryTime: values.dailySummaryTime,
        notificationsEnabled: values.notificationsEnabled,
        updatedAt: now,
      })
      .where(eq(userSettings.userId, userId))
      .returning();

    return toResponse(updated);
  },
};
