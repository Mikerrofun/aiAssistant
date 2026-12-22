import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { selectContextWindow } from "@/entities/assistant-context/model/window";
import { AdapterError } from "@/shared/lib/errors";
import { withRetry } from "@/shared/lib/retry";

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

  it("uses 1 second pause by default", async () => {
    let calls = 0;
    const promise = withRetry(async () => {
      calls++;
      if (calls === 1) throw new AdapterError("net", "reset", { retryable: true });
      return calls;
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe(2);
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
