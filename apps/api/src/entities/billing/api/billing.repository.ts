import { asc, eq, sql } from "drizzle-orm";
import { getDb, type DbClient } from "@/shared/db/client";
import { assistantRuns, users } from "@/shared/db/schema";
import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import {
  parseNumericUsd,
  roundUsd6,
  sumCostBreakdownUsd,
  toUsdNumericString,
} from "@/entities/assistant-run/model/costs";

export type DbExecutor = DbClient | Parameters<Parameters<DbClient["transaction"]>[0]>[0];

export const billingRepository = {
  async getPrimaryUserBalance(
    executor: DbExecutor = getDb(),
  ): Promise<{ userId: string | null; balanceUsd: number }> {
    const [row] = await executor
      .select({
        id: users.id,
        balanceUsd: users.balanceUsd,
      })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(1);

    if (!row) {
      return { userId: null, balanceUsd: 0 };
    }

    return {
      userId: row.id,
      balanceUsd: parseNumericUsd(row.balanceUsd),
    };
  },

  async chargeRunCostDelta(
    tx: DbExecutor,
    runId: string,
    costs: AssistantCostBreakdown,
  ): Promise<number> {
    const nextTotalUsd = sumCostBreakdownUsd(costs);
    if (nextTotalUsd <= 0) return 0;

    const [runRow] = await tx
      .select({ billedCostUsd: assistantRuns.billedCostUsd })
      .from(assistantRuns)
      .where(eq(assistantRuns.id, runId))
      .for("update")
      .limit(1);

    if (!runRow) return 0;

    const prevBilledUsd = parseNumericUsd(runRow.billedCostUsd);
    const delta = roundUsd6(nextTotalUsd - prevBilledUsd);
    if (delta <= 0) return 0;

    await tx
      .update(assistantRuns)
      .set({ billedCostUsd: toUsdNumericString(nextTotalUsd) })
      .where(eq(assistantRuns.id, runId));

    const [primaryUser] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(1);

    if (primaryUser) {
      const deltaStr = toUsdNumericString(delta);
      await tx
        .update(users)
        .set({
          balanceUsd: sql`${users.balanceUsd} - ${deltaStr}::numeric(12, 6)`,
          updatedAt: new Date(),
        })
        .where(eq(users.id, primaryUser.id));
    }

    return delta;
  },
};
