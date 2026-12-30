import { describe, expect, it } from "vitest";
import { assistantRuns, users } from "@/shared/db/schema";
import { billingRepository } from "@/entities/billing/api/billing.repository";
import {
  parseNumericUsd,
  sumCostBreakdownUsd,
  toUsdNumericString,
} from "@/entities/assistant-run/model/costs";

function createFakeTx(initial: { billedCostUsd: string; balanceUsd: string }) {
  const state = {
    billedCostUsd: initial.billedCostUsd,
    balanceUsd: initial.balanceUsd,
    userUpdates: 0,
    runUpdates: 0,
  };

  const tx = {
    select: () => ({
      from: (table: unknown) => {
        if (table === assistantRuns) {
          return {
            where: () => ({
              for: () => ({
                limit: async () => [{ billedCostUsd: state.billedCostUsd }],
              }),
            }),
          };
        }
        if (table === users) {
          return {
            where: () => ({
              orderBy: () => ({
                limit: async () => [{ id: "user-1" }],
              }),
            }),
          };
        }
        throw new Error("unexpected table");
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (table === assistantRuns) {
            state.runUpdates += 1;
            state.billedCostUsd = String(values.billedCostUsd);
          } else if (table === users) {
            state.userUpdates += 1;
            const sqlObj = values.balanceUsd as { queryChunks?: unknown[] };
            const deltaChunk = sqlObj?.queryChunks?.find(
              (chunk) => typeof chunk === "string" && /^\d+\.\d{6}$/.test(chunk),
            );
            const delta = typeof deltaChunk === "string" ? Number(deltaChunk) : 0;
            state.balanceUsd = toUsdNumericString(Number(state.balanceUsd) - delta);
          }
        },
      }),
    }),
  };

  return { tx: tx as never, state };
}

describe("cost math helpers", () => {
  it("sums only finite positive stage costs rounded to 6 decimals", () => {
    expect(
      sumCostBreakdownUsd({
        speechToText: 0.0001,
        validationRun: 0.0002,
        commandRouter: null,
        taskCreate: 0.0003333,
      }),
    ).toBe(0.000633);
    expect(sumCostBreakdownUsd({})).toBe(0);
    expect(sumCostBreakdownUsd(null)).toBe(0);
    expect(parseNumericUsd("0.985000")).toBe(0.985);
    expect(toUsdNumericString(0.985)).toBe("0.985000");
  });
});

describe("billingRepository.chargeRunCostDelta", () => {
  it("charges only incremental delta across stages and is idempotent on retries", async () => {
    const { tx, state } = createFakeTx({
      billedCostUsd: "0.000000",
      balanceUsd: "0.985000",
    });

    const d1 = await billingRepository.chargeRunCostDelta(tx, "run-1", {
      speechToText: 0.001,
    });
    expect(d1).toBe(0.001);
    expect(state.billedCostUsd).toBe("0.001000");
    expect(state.balanceUsd).toBe("0.984000");

    // Retry with identical costs must not double-charge.
    const dRetry = await billingRepository.chargeRunCostDelta(tx, "run-1", {
      speechToText: 0.001,
    });
    expect(dRetry).toBe(0);
    expect(state.runUpdates).toBe(1);
    expect(state.userUpdates).toBe(1);

    // Subsequent stage charges only the new delta.
    const d2 = await billingRepository.chargeRunCostDelta(tx, "run-1", {
      speechToText: 0.001,
      validationRun: 0.0005,
    });
    expect(d2).toBe(0.0005);
    expect(state.billedCostUsd).toBe("0.001500");
    expect(state.balanceUsd).toBe("0.983500");
  });

  it("does not charge already-backfilled historical runs", async () => {
    const { tx, state } = createFakeTx({
      billedCostUsd: "0.015000",
      balanceUsd: "0.985000",
    });

    const delta = await billingRepository.chargeRunCostDelta(tx, "run-old", {
      speechToText: 0.01,
      validationRun: 0.005,
    });
    expect(delta).toBe(0);
    expect(state.balanceUsd).toBe("0.985000");
    expect(state.userUpdates).toBe(0);
  });
});
