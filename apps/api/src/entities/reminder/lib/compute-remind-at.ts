import {
  DAY_BEFORE_TODAY_FALLBACK_HOURS,
  DEFAULT_REMINDER_TIME,
  DEFAULT_REMINDER_TIMEZONE,
} from "../model/config";
import type { ComputedRemindAt, ComputeRemindAtInput, ReminderDraft, TaskReminderRuleInput } from "../model/types";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const LOCAL_DATETIME_RE = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
const OFFSET_ISO_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/i;

function resolveTimeZone(timezone?: string): string {
  const candidate = timezone?.trim();
  if (!candidate) return DEFAULT_REMINDER_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_REMINDER_TIMEZONE;
  }
}

function parseValidIsoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

function parseValidTimeHm(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(trimmed);
  return match ? `${match[1]}:${match[2]}` : null;
}

function getLocalDateParts(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
    second: pick("second"),
  };
}

export function getLocalDateKey(date: Date, timeZone: string = DEFAULT_REMINDER_TIMEZONE): string {
  const tz = resolveTimeZone(timeZone);
  const { year, month, day } = getLocalDateParts(date, tz);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function shiftIsoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day, 12, 0, 0) + days * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Converts a wall-clock date + time in the target IANA timezone to a UTC Date.
 * Uses two-pass offset adjustment so DST boundaries resolve cleanly.
 */
export function zonedDateTimeToUtc(
  isoDate: string,
  timeHm: string,
  timeZone: string = DEFAULT_REMINDER_TIMEZONE,
): Date | null {
  const validDate = parseValidIsoDate(isoDate);
  const validTime = parseValidTimeHm(timeHm);
  if (!validDate || !validTime) return null;

  const tz = resolveTimeZone(timeZone);
  const [year, month, day] = validDate.split("-").map(Number);
  const [hour, minute] = validTime.split(":").map(Number);
  const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const offsetAt = (ms: number) => {
    const local = getLocalDateParts(new Date(ms), tz);
    const localAsUtcMs = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second,
      0,
    );
    return localAsUtcMs - ms;
  };

  const firstPass = targetUtcMs - offsetAt(targetUtcMs);
  const refined = targetUtcMs - offsetAt(firstPass);
  return new Date(refined);
}

export function parseRemindAtIso(
  raw: string | null | undefined,
  timeZone: string = DEFAULT_REMINDER_TIMEZONE,
): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (OFFSET_ISO_RE.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const localMatch = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(trimmed);
  if (localMatch) {
    return zonedDateTimeToUtc(localMatch[1], `${localMatch[2]}:${localMatch[3]}`, timeZone);
  }

  return null;
}

export function normalizeReminderDraft(raw: unknown): ReminderDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const rawKind = typeof record.kind === "string" ? record.kind.trim().toUpperCase() : "";
  if (
    rawKind !== "NONE" &&
    rawKind !== "DAY_BEFORE" &&
    rawKind !== "ON_DUE_DATE" &&
    rawKind !== "CUSTOM"
  ) {
    return null;
  }

  const kind: TaskReminderRuleInput = rawKind;
  if (kind === "NONE") return null;

  const remindTime =
    typeof record.remindTime === "string" ? parseValidTimeHm(record.remindTime) : null;
  const rawRemindAt =
    typeof record.remindAt === "string" && record.remindAt.trim() ? record.remindAt.trim() : null;
  const remindAt =
    rawRemindAt && (OFFSET_ISO_RE.test(rawRemindAt) || LOCAL_DATETIME_RE.test(rawRemindAt))
      ? rawRemindAt
      : null;

  if (kind === "CUSTOM" && !remindAt && !remindTime) {
    return null;
  }

  return {
    kind,
    remindAt,
    remindTime,
    isApproximate: record.isApproximate === true,
  };
}

export function computeRemindAt(input: ComputeRemindAtInput): ComputedRemindAt | null {
  const { draft } = input;
  if (!draft || draft.kind === "NONE") return null;

  const now = input.now ?? new Date();
  const timezone = resolveTimeZone(input.timezone);
  const defaultTime = parseValidTimeHm(input.defaultTime) ?? DEFAULT_REMINDER_TIME;
  const fallbackHours = input.fallbackHours ?? DAY_BEFORE_TODAY_FALLBACK_HOURS;
  const dueDate = parseValidIsoDate(input.dueDate);
  const dueTime = parseValidTimeHm(input.dueTime);
  const remindTime = parseValidTimeHm(draft.remindTime);

  let result: ComputedRemindAt | null = null;

  if (draft.kind === "DAY_BEFORE") {
    if (!dueDate) return null;

    const todayKey = getLocalDateKey(now, timezone);
    const dayBeforeDate = shiftIsoDate(dueDate, -1);
    const targetTime = remindTime ?? defaultTime;
    const candidate = zonedDateTimeToUtc(dayBeforeDate, targetTime, timezone);

    // When dueDate is today (or yesterday's reminder slot is already past), fall back
    // to 2 hours before dueDateTime, but only if dueTime is known and the slot is still > now.
    if (dueDate === todayKey || !candidate || candidate.getTime() <= now.getTime()) {
      if (!dueTime) return null;
      const dueDateTime = zonedDateTimeToUtc(dueDate, dueTime, timezone);
      if (!dueDateTime) return null;
      const fallback = new Date(dueDateTime.getTime() - fallbackHours * 3_600_000);
      if (fallback.getTime() <= now.getTime()) return null;
      return {
        kind: "DAY_BEFORE",
        remindAt: fallback,
        isApproximate: draft.isApproximate === true,
      };
    }

    result = {
      kind: "DAY_BEFORE",
      remindAt: candidate,
      isApproximate: draft.isApproximate === true || !remindTime,
    };
  } else if (draft.kind === "ON_DUE_DATE") {
    if (!dueDate) return null;

    const targetTime = remindTime ?? dueTime ?? defaultTime;
    const candidate = zonedDateTimeToUtc(dueDate, targetTime, timezone);
    if (!candidate) return null;

    result = {
      kind: "ON_DUE_DATE",
      remindAt: candidate,
      isApproximate: draft.isApproximate === true || (!remindTime && !dueTime),
    };
  } else if (draft.kind === "CUSTOM") {
    const explicit = parseRemindAtIso(draft.remindAt, timezone);
    if (explicit) {
      result = {
        kind: "CUSTOM",
        remindAt: explicit,
        isApproximate: draft.isApproximate === true,
      };
    } else if (dueDate && remindTime) {
      const candidate = zonedDateTimeToUtc(dueDate, remindTime, timezone);
      if (candidate) {
        result = {
          kind: "CUSTOM",
          remindAt: candidate,
          isApproximate: draft.isApproximate === true,
        };
      }
    }
  }

  if (!result || result.remindAt.getTime() <= now.getTime()) {
    return null;
  }

  return result;
}
