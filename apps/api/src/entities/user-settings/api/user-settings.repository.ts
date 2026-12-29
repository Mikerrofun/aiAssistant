import { desc } from "drizzle-orm";
import { getDb } from "@/shared/db/client";
import { userSettings } from "@/shared/db/schema";

const DEFAULT_TIMEZONE = "Europe/Moscow";

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const userSettingsRepository = {
  async getTimezone(fallback = DEFAULT_TIMEZONE): Promise<string> {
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
};
