import { AdapterError, ConfigError } from "./errors";

export type RetryOptions = {
  attempts?: number;
  delayMs?: number;
  shouldRetry?: (error: unknown) => boolean;
  onRetry?: (error: unknown, nextAttempt: number) => void;
};

const RETRYABLE_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "ABORT_ERR",
]);

// Postgres connection/unavailability SQLSTATEs: class 08 (connection exception)
// and specific operator intervention / resource exhaustion codes.
const RETRYABLE_DB_CODES = new Set(["57P01", "57P02", "57P03", "53300"]);

function getErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

function getCauseCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  return getErrorCode((error as { cause?: unknown }).cause);
}

export function isRetryableError(error: unknown): boolean {
  if (error instanceof ConfigError) return false;

  if (error instanceof AdapterError) {
    if (error.retryable !== null) return error.retryable;
    if (error.status !== null) {
      return error.status === 408 || error.status === 429 || (error.status >= 500 && error.status <= 599);
    }
  }

  const status = typeof error === "object" && error !== null ? (error as { status?: unknown }).status : null;
  if (typeof status === "number") {
    return status === 408 || status === 429 || (status >= 500 && status <= 599);
  }

  const code = getErrorCode(error);
  if (code && RETRYABLE_CODES.has(code)) return true;

  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") return true;
    if (/fetch failed/i.test(error.message)) return true;
    if (/timeout/i.test(error.name)) return true;
  }

  return false;
}

export function isRetryableDbError(error: unknown): boolean {
  if (error instanceof ConfigError) return false;

  for (const code of [getErrorCode(error), getCauseCode(error)]) {
    if (!code) continue;
    if (code.startsWith("08")) return true;
    if (RETRYABLE_DB_CODES.has(code) || RETRYABLE_CODES.has(code)) return true;
  }

  return isRetryableError(error);
}

export async function withRetry<T>(operation: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const attempts = Math.max(1, Math.floor(options.attempts ?? 3));
  const delayMs = Math.max(0, options.delayMs ?? 1000);
  const shouldRetry = options.shouldRetry ?? isRetryableError;

  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const canRetry = attempt < attempts && shouldRetry(error);
      if (!canRetry) throw error;

      const errorName = error instanceof Error ? error.name : "UnknownError";
      const errorCode = getErrorCode(error);
      console.warn(`[retry] attempt ${attempt}/${attempts} failed (${errorName}${errorCode ? `:${errorCode}` : ""}), retrying`);
      options.onRetry?.(error, attempt + 1);
      if (delayMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw lastError;
}

export async function withDbRetry<T>(operation: () => Promise<T>): Promise<T> {
  return withRetry(operation, {
    attempts: 3,
    delayMs: 1000,
    shouldRetry: isRetryableDbError,
  });
}
