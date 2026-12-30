
import { and, desc, eq, notInArray } from "drizzle-orm";
import type { DbClient } from "@/shared/db/client";
import { assistantContext } from "@/shared/db/schema";
import { CONTEXT_WINDOW_LIMIT } from "../model/window";

export type DbExecutor = Pick<
  DbClient,
  "select" | "insert" | "update" | "delete"
>;

export const assistantContextRepository = {
  async insertInContext(
    executor: DbExecutor,
    input: { assistantId: string; runId: string; text: string },
  ): Promise<void> {
    await executor
      .insert(assistantContext)
      .values({
        assistantId: input.assistantId,
        runId: input.runId,
        text: input.text,
        role: "USER",
        status: "IN_CONTEXT",
      })
      .onConflictDoNothing();
  },

  async archiveOutsideWindow(
    executor: DbExecutor,
    assistantId: string,
    keepIds: string[],
  ): Promise<void> {
    const condition = keepIds.length
      ? and(
          eq(assistantContext.assistantId, assistantId),
          eq(assistantContext.status, "IN_CONTEXT"),
          notInArray(assistantContext.id, keepIds),
        )
      : and(
          eq(assistantContext.assistantId, assistantId),
          eq(assistantContext.status, "IN_CONTEXT"),
        );

    await executor
      .update(assistantContext)
      .set({ status: "ARCHIVED" })
      .where(condition);
  },

  async listWindowIds(
    executor: DbExecutor,
    assistantId: string,
    limit = CONTEXT_WINDOW_LIMIT,
  ): Promise<string[]> {
    const rows = await executor
      .select({ id: assistantContext.id })
      .from(assistantContext)
      .where(
        and(
          eq(assistantContext.assistantId, assistantId),
          eq(assistantContext.status, "IN_CONTEXT"),
        ),
      )
      .orderBy(
        desc(assistantContext.createdAt),
        desc(assistantContext.id),
      )
      .limit(limit);

    return rows.map((row) => row.id);
  },
};
