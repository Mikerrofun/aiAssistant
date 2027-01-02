import { AsyncLocalStorage } from "node:async_hooks";
import { getDb } from "@/shared/db/client";
import { errors, type ErrorSeverity } from "@/shared/db/schema/errors";
import {
  AdapterError,
  AppError,
  CommandPipelineError,
  ConfigError,
  TranscriptPipelineError,
} from "./errors";

export type ErrorLogContext = {
  runId?: string | null;
  stage?: string | null;
};

export type RecordErrorInput = {
  source: string;
  stage?: string | null;
  code: string;
  message: string;
  severity?: ErrorSeverity;
  runId?: string | null;
  details?: Record<string, unknown> | null;
};

export type PersistedErrorEntry = {
  source: string;
  stage: string | null;
  code: string;
  message: string;
  severity: ErrorSeverity;
  runId: string | null;
  details: Record<string, unknown> | null;
};

export type ErrorLogSink = (entry: PersistedErrorEntry) => void | Promise<void>;

const MAX_MESSAGE_LENGTH = 2000;
const MAX_STACK_LENGTH = 2000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const errorContextStorage = new AsyncLocalStorage<ErrorLogContext>();
let customSink: ErrorLogSink | null = null;

export function runWithErrorContext<T>(context: ErrorLogContext, fn: () => T): T {
  const current = errorContextStorage.getStore();
  const merged: ErrorLogContext = {
    runId: context.runId !== undefined ? context.runId : current?.runId,
    stage: context.stage !== undefined ? context.stage : current?.stage,
  };
  return errorContextStorage.run(merged, fn);
}

export function getErrorContext(): ErrorLogContext {
  return errorContextStorage.getStore() ?? {};
}

export function setErrorLogSink(sink: ErrorLogSink | null): void {
  customSink = sink;
}

function truncateText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 3)}...`;
}

function normalizeRunId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function sanitizeDetails(details: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!details) return null;
  try {
    const serialized = JSON.stringify(details);
    if (!serialized || serialized === "{}") return null;
    return JSON.parse(serialized) as Record<string, unknown>;
  } catch {
    return { serializationError: true };
  }
}

export function extractErrorMeta(error: unknown): {
  code: string;
  message: string;
  details: Record<string, unknown>;
} {
  if (error instanceof AdapterError) {
    return {
      code: error.code,
      message: error.message,
      details: {
        errorName: error.name,
        ...(error.status !== null ? { status: error.status } : {}),
        ...(error.retryable !== null ? { retryable: error.retryable } : {}),
      },
    };
  }

  if (error instanceof AppError) {
    return {
      code: error.code,
      message: error.message,
      details: {
        errorName: error.name,
        statusCode: error.statusCode,
      },
    };
  }

  if (error instanceof CommandPipelineError) {
    return {
      code: error.commandCode,
      message: error.message,
      details: { errorName: error.name },
    };
  }

  if (error instanceof TranscriptPipelineError) {
    return {
      code: error.pipelineCode,
      message: error.message,
      details: { errorName: error.name },
    };
  }

  if (error instanceof ConfigError) {
    return {
      code: "config_error",
      message: error.message,
      details: { errorName: error.name },
    };
  }

  if (error instanceof Error) {
    const rawCode = (error as { code?: unknown }).code;
    const rawStatus = (error as { status?: unknown }).status;
    return {
      code: typeof rawCode === "string" && rawCode.trim() ? rawCode.trim() : error.name || "error",
      message: error.message || error.name || "Unknown error",
      details: {
        errorName: error.name,
        ...(typeof rawStatus === "number" ? { status: rawStatus } : {}),
        ...(error.stack ? { stack: truncateText(error.stack, MAX_STACK_LENGTH) } : {}),
      },
    };
  }

  return {
    code: "unknown_error",
    message: typeof error === "string" ? error : String(error),
    details: {},
  };
}

async function persistErrorToDb(entry: PersistedErrorEntry): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) return;
  await getDb().insert(errors).values({
    source: entry.source,
    stage: entry.stage,
    code: entry.code,
    message: entry.message,
    severity: entry.severity,
    runId: entry.runId,
    details: entry.details,
  });
}

/**
 * Best-effort structured error persistence to the `errors` table.
 * Never throws and never blocks the caller's hot path.
 */
export function recordError(input: RecordErrorInput): void {
  const ctx = errorContextStorage.getStore();
  const entry: PersistedErrorEntry = {
    source: input.source.trim() || "unknown",
    stage: input.stage !== undefined ? (input.stage?.trim() || null) : (ctx?.stage?.trim() || null),
    code: truncateText(input.code || "unknown_error", 160),
    message: truncateText(input.message || input.code || "Unknown error", MAX_MESSAGE_LENGTH),
    severity: input.severity ?? "error",
    runId: normalizeRunId(input.runId !== undefined ? input.runId : ctx?.runId),
    details: sanitizeDetails(input.details),
  };

  const sink = customSink ?? persistErrorToDb;
  Promise.resolve()
    .then(() => sink(entry))
    .catch((err) => {
      console.warn(
        "[error-logger] failed to persist error:",
        err instanceof Error ? err.message : String(err),
      );
    });
}
