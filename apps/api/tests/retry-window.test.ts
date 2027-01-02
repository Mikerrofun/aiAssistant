import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { selectContextWindow } from "@/entities/assistant-context/model/window";
import { AdapterError } from "@/shared/lib/errors";
import { isRetryableDbError, withDbRetry, withRetry } from "@/shared/lib/retry";

describe("withRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("succeeds on the second attempt after the delay", async () => {
    let calls = 0;
    const promise = withRetry(
      async () => {
        calls++;
        if (calls === 1) throw new AdapterError("net", "fetch failed", { retryable: true });
        return "ok";
      },
      { attempts: 3, delayMs: 1000 },
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(promise).resolves.toBe("ok");
    expect(calls).toBe(2);
  });

  it("rejects after three failed attempts", async () => {
    let calls = 0;
    const promise = withRetry(
      async () => {
        calls++;
        throw new AdapterError("net", "timeout", { retryable: true });
      },
      { attempts: 3, delayMs: 1000 },
    );

    const assertion = expect(promise).rejects.toThrow("timeout");
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(calls).toBe(3);
  });

  it("does not retry non-retryable HTTP errors", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new AdapterError("http", "bad request", { status: 400 });
        },
        { attempts: 3, delayMs: 1000 },
      ),
    ).rejects.toThrow("bad request");
    expect(calls).toBe(1);
  });

  it("uses 1.5 second pause by default and caps backoff at 2 seconds", async () => {
    let calls = 0;
    const promise = withRetry(async () => {
      calls++;
      if (calls === 1) throw new AdapterError("net", "reset", { retryable: true });
      return calls;
    });

    await vi.advanceTimersByTimeAsync(1499);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe(2);

    let cappedCalls = 0;
    const cappedPromise = withRetry(
      async () => {
        cappedCalls++;
        if (cappedCalls === 1) throw new AdapterError("net", "reset", { retryable: true });
        return cappedCalls;
      },
      { attempts: 2, delayMs: 10_000 },
    );

    await vi.advanceTimersByTimeAsync(1999);
    expect(cappedCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(cappedPromise).resolves.toBe(2);
  });

  it("withDbRetry makes three attempts with a 1.5 second pause for Postgres connection errors", async () => {
    let calls = 0;
    const pgError = Object.assign(new Error("connection terminated"), { code: "57P03" });
    const promise = withDbRetry(async () => {
      calls++;
      throw pgError;
    });
    const assertion = expect(promise).rejects.toThrow("connection terminated");

    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1499);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(1500);
    await assertion;
    expect(calls).toBe(3);
  });

  it("withDbRetry does not retry uniqueness and constraint violations", async () => {
    let calls = 0;
    await expect(
      withDbRetry(async () => {
        calls++;
        throw Object.assign(new Error("duplicate key value"), { code: "23505" });
      }),
    ).rejects.toThrow("duplicate key value");
    expect(calls).toBe(1);
  });

  it("isRetryableDbError recognizes connection/unavailability codes only", () => {
    expect(isRetryableDbError({ code: "08006" })).toBe(true);
    expect(isRetryableDbError({ code: "08003" })).toBe(true);
    expect(isRetryableDbError({ code: "57P01" })).toBe(true);
    expect(isRetryableDbError({ code: "57P02" })).toBe(true);
    expect(isRetryableDbError({ code: "57P03" })).toBe(true);
    expect(isRetryableDbError({ code: "53300" })).toBe(true);
    expect(isRetryableDbError({ code: "23505" })).toBe(false);
    expect(isRetryableDbError({ code: "23503" })).toBe(false);
    expect(isRetryableDbError({ cause: { code: "ECONNRESET" } })).toBe(true);
  });
});

describe("selectContextWindow", () => {
  it("keeps the 20 latest entries and archives the rest", () => {
    const base = new Date("2026-01-01T00:00:00Z").getTime();
    const items = Array.from({ length: 25 }, (_, index) => ({
      id: `id-${String(index + 1).padStart(2, "0")}`,
      createdAt: new Date(base + index * 1000),
    }));

    const { kept, archived } = selectContextWindow(items);
    expect(kept).toHaveLength(20);
    expect(archived).toHaveLength(5);
    expect(kept[0].id).toBe("id-25");
    expect(kept[19].id).toBe("id-06");
    expect(archived.map((item) => item.id)).toEqual([
      "id-05",
      "id-04",
      "id-03",
      "id-02",
      "id-01",
    ]);
  });
});
