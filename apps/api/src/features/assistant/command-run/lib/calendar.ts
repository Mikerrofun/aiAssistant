import { CALENDAR_HORIZON_DAYS, DEFAULT_TIMEZONE } from "../model/config";
import type { CalendarDay } from "../model/types";

const RELATIVE_LABELS: Record<number, string> = {
  0: "сегодня",
  1: "завтра",
  2: "послезавтра",
};

function resolveTimeZone(timezone?: string): string {
  const candidate = timezone?.trim();
  if (!candidate) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function getLocalDateParts(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  return { year, month, day };
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function buildCalendar(
  now: Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE,
  horizonDays: number = CALENDAR_HORIZON_DAYS,
): CalendarDay[] {
  const resolvedTz = resolveTimeZone(timezone);
  const { year, month, day } = getLocalDateParts(now, resolvedTz);
  const weekdayFormatter = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    weekday: "long",
  });

  // Anchoring at UTC noon avoids DST boundary shifts when stepping calendar days.
  const baseUtcNoon = Date.UTC(year, month - 1, day, 12, 0, 0);
  const count = Math.max(1, Math.floor(horizonDays));
  const result: CalendarDay[] = [];

  for (let offset = 0; offset < count; offset++) {
    const current = new Date(baseUtcNoon + offset * 24 * 60 * 60 * 1000);
    const isoDate = formatIsoDate(
      current.getUTCFullYear(),
      current.getUTCMonth() + 1,
      current.getUTCDate(),
    );
    const weekdayRu = weekdayFormatter.format(current).toLowerCase();
    result.push({
      date: isoDate,
      weekdayRu,
      relativeLabel: RELATIVE_LABELS[offset] ?? null,
    });
  }

  return result;
}

export function formatCalendarForPrompt(days: readonly CalendarDay[], timezone: string): string {
  const lines = days.map((entry) => {
    const suffix = entry.relativeLabel ? ` (${entry.relativeLabel})` : "";
    return `- ${entry.date} — ${entry.weekdayRu}${suffix}`;
  });
  return `Календарь (${timezone}):\n${lines.join("\n")}`;
}
