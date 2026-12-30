import { TIME_ZONE } from "@/shared/config/app";
import type { ReminderDraft, ReminderKind, TaskReminderRuleInput } from "./types";

export const REMINDERS_STORAGE_KEY = "ai-assistant:reminders:v1";
export const DEFAULT_REMINDER_TIME = "09:00";
const DAY_BEFORE_TODAY_FALLBACK_HOURS = 2;

export const TASK_REMINDER_LABELS: Record<TaskReminderRuleInput, string> = {
  NONE: "Без напоминания",
  DAY_BEFORE: "За день до срока",
  ON_DUE_DATE: "В день задачи",
  CUSTOM: "В указанное дату и время",
};

export const REMINDER_KIND_LABELS: Record<ReminderKind, string> = {
  DAY_BEFORE: "За день",
  ON_DUE_DATE: "В день задачи",
  CUSTOM: "Вручную",
  OVERDUE_3_DAYS: "Просрочено 3 дня",
};

const MSK_PARTS_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function toMskDateAndTimeInputs(iso: string): { date: string; time: string } {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { date: "", time: "" };
  }
  const parts = MSK_PARTS_FORMATTER.formatToParts(parsed);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${pick("year")}-${pick("month")}-${pick("day")}`,
    time: `${pick("hour")}:${pick("minute")}`,
  };
}

/**
 * Formats YYYY-MM-DD + HH:mm in Europe/Moscow as an ISO-8601 timestamp with +03:00 offset
 * and validates that the resulting moment is strictly in the future.
 */
export function buildAndValidateCustomRemindAt(
  date: string,
  time: string,
  nowMs: number = Date.now(),
): { iso: string | null; error: string | null } {
  const trimmedDate = date.trim();
  const trimmedTime = time.trim();

  if (!trimmedDate || !trimmedTime) {
    return { iso: null, error: "Укажите дату и время напоминания" };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
    return { iso: null, error: "Некорректная дата напоминания" };
  }
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(trimmedTime)) {
    return { iso: null, error: "Некорректное время напоминания (ЧЧ:ММ)" };
  }

  const iso = `${trimmedDate}T${trimmedTime}:00+03:00`;
  const parsedMs = Date.parse(iso);
  if (Number.isNaN(parsedMs)) {
    return { iso: null, error: "Некорректные дата или время напоминания" };
  }
  if (parsedMs <= nowMs) {
    return { iso: null, error: "Время напоминания должно быть в будущем" };
  }

  return { iso, error: null };
}

export function formatReminderShortDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(parsed)
    .replace(".", "");
}

export type PendingReminderPreview =
  | {
      willCreate: true;
      kind: Exclude<ReminderKind, "OVERDUE_3_DAYS">;
      remindAtIso: string;
      isApproximate: boolean;
    }
  | {
      willCreate: false;
      kind: Exclude<ReminderKind, "OVERDUE_3_DAYS">;
      reason: string;
    };

function shiftIsoDateKey(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day, 12, 0, 0) + days * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

function mskToIso(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):([0-5]\d)$/.test(time)) {
    return null;
  }
  const parsed = new Date(`${date}T${time}:00+03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Mirrors backend computeRemindAt so the pending-action card accurately shows
 * the resolved timestamp, approximate flag, or a skip warning before confirm().
 */
export function resolvePendingReminderPreview(input: {
  reminder: ReminderDraft | null | undefined;
  dueDate: string | null | undefined;
  dueTime: string | null | undefined;
  nowMs?: number;
}): PendingReminderPreview | null {
  const { reminder } = input;
  if (!reminder || reminder.kind === "NONE") return null;

  const nowMs = input.nowMs ?? Date.now();
  const dueDate = input.dueDate?.trim() || null;
  const dueTime = input.dueTime?.trim() || null;
  const remindTime = reminder.remindTime?.trim() || null;
  const todayKey = toMskDateAndTimeInputs(new Date(nowMs).toISOString()).date;

  if (reminder.kind === "DAY_BEFORE") {
    if (!dueDate) {
      return { willCreate: false, kind: "DAY_BEFORE", reason: "Укажите дату задачи для расчёта" };
    }
    const dayBefore = shiftIsoDateKey(dueDate, -1);
    const candidate = mskToIso(dayBefore, remindTime ?? DEFAULT_REMINDER_TIME);
    if (dueDate === todayKey || !candidate || candidate.getTime() <= nowMs) {
      if (!dueTime) {
        return {
          willCreate: false,
          kind: "DAY_BEFORE",
          reason: "Не создастся: сегодня без времени задачи",
        };
      }
      const dueDateTime = mskToIso(dueDate, dueTime);
      if (!dueDateTime) {
        return { willCreate: false, kind: "DAY_BEFORE", reason: "Некорректный срок задачи" };
      }
      const fallback = new Date(dueDateTime.getTime() - DAY_BEFORE_TODAY_FALLBACK_HOURS * 3_600_000);
      if (fallback.getTime() <= nowMs) {
        return {
          willCreate: false,
          kind: "DAY_BEFORE",
          reason: "Не создастся: за 2 ч до срока уже в прошлом",
        };
      }
      return {
        willCreate: true,
        kind: "DAY_BEFORE",
        remindAtIso: fallback.toISOString(),
        isApproximate: Boolean(reminder.isApproximate),
      };
    }
    return {
      willCreate: true,
      kind: "DAY_BEFORE",
      remindAtIso: candidate.toISOString(),
      isApproximate: Boolean(reminder.isApproximate) || !remindTime,
    };
  }

  if (reminder.kind === "ON_DUE_DATE") {
    if (!dueDate) {
      return { willCreate: false, kind: "ON_DUE_DATE", reason: "Укажите дату задачи для расчёта" };
    }
    const candidate = mskToIso(dueDate, remindTime ?? dueTime ?? DEFAULT_REMINDER_TIME);
    if (!candidate || candidate.getTime() <= nowMs) {
      return {
        willCreate: false,
        kind: "ON_DUE_DATE",
        reason: "Не создастся: время напоминания уже в прошлом",
      };
    }
    return {
      willCreate: true,
      kind: "ON_DUE_DATE",
      remindAtIso: candidate.toISOString(),
      isApproximate: Boolean(reminder.isApproximate) || (!remindTime && !dueTime),
    };
  }

  // CUSTOM
  let explicit: Date | null = null;
  if (reminder.remindAt) {
    const parsed = new Date(reminder.remindAt);
    if (!Number.isNaN(parsed.getTime())) explicit = parsed;
  } else if (dueDate && remindTime) {
    explicit = mskToIso(dueDate, remindTime);
  }
  if (!explicit) {
    return { willCreate: false, kind: "CUSTOM", reason: "Не задано точное время напоминания" };
  }
  if (explicit.getTime() <= nowMs) {
    return {
      willCreate: false,
      kind: "CUSTOM",
      reason: "Не создастся: время напоминания уже в прошлом",
    };
  }
  return {
    willCreate: true,
    kind: "CUSTOM",
    remindAtIso: explicit.toISOString(),
    isApproximate: Boolean(reminder.isApproximate),
  };
}
