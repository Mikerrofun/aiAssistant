import { TIME_ZONE } from "@/shared/config/app";

const MSK_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function getTodayKey(): string {
  return MSK_DATE_FORMATTER.format(new Date());
}

export function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

export function shiftDateKey(dateKey: string, days: number): string {
  const date = parseDateKey(dateKey);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function diffInDays(dateKey: string, baseKey: string): number {
  const msInDay = 24 * 60 * 60 * 1000;
  return Math.round((parseDateKey(dateKey).getTime() - parseDateKey(baseKey).getTime()) / msInDay);
}

export function timeToMinutes(time?: string | null): number {
  if (!time) return Number.POSITIVE_INFINITY;
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function formatLongDate(dateKey: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
  }).format(parseDateKey(dateKey));
}

export function formatWeekdayLong(dateKey: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    weekday: "long",
  }).format(parseDateKey(dateKey));
}

export function formatDateWithWeekday(dateKey: string): string {
  const weekday = formatWeekdayLong(dateKey);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${formatLongDate(dateKey)}`;
}

export function formatDateUpper(dateKey: string): string {
  return `${formatWeekdayLong(dateKey)}, ${formatLongDate(dateKey)}`.toUpperCase();
}

export function formatDateShort(dateKey: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  })
    .format(parseDateKey(dateKey))
    .replace(".", "");
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function isoDaysFromNow(days: number, hours = 0, minutes = 0): string {
  return new Date(Date.now() + days * 86_400_000 + hours * 3_600_000 + minutes * 60_000).toISOString();
}

export function isoMinutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function pluralizeRu(count: number, forms: readonly [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

export function tasksCountLabel(count: number): string {
  return `${count} ${pluralizeRu(count, ["задача", "задачи", "задач"])}`;
}

export type DueTone = "overdue" | "today" | "tomorrow" | "future";

export interface DueDescription {
  label: string;
  tone: DueTone;
  daysDiff: number;
}

export function describeDueDate(dueDate: string, todayKey = getTodayKey()): DueDescription {
  const daysDiff = diffInDays(dueDate, todayKey);
  if (daysDiff < 0) {
    return { label: formatLongDate(dueDate), tone: "overdue", daysDiff };
  }
  if (daysDiff === 0) {
    return { label: "Сегодня", tone: "today", daysDiff };
  }
  if (daysDiff === 1) {
    return { label: "Завтра", tone: "tomorrow", daysDiff };
  }
  return { label: formatLongDate(dueDate), tone: "future", daysDiff };
}

export function overdueDaysLabel(days: number): string {
  const value = Math.abs(days);
  return `${pluralizeRu(value, ["день", "дня", "дней"])} просрочки`;
}
