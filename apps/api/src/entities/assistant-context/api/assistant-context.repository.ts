import { and, desc, eq, gte, notInArray } from "drizzle-orm";
import { getDb, type DbClient } from "@/shared/db/client";
import { assistantContext } from "@/shared/db/schema";
import type {
  AssistantContextEntry,
  InsertAssistantContextInput,
  ListRecentContextOptions,
} from "../model/types";
import { CONTEXT_WINDOW_LIMIT } from "../model/window";

export type DbExecutor = Pick<DbClient, "select" | "insert" | "update" | "delete">;

export const assistantContextRepository = {
  async insertInContext(executor: DbExecutor, input: InsertAssistantContextInput): Promise<void> {
    await executor
      .insert(assistantContext)
      .values({
        assistantId: input.assistantId,
        runId: input.runId,
        role: input.role ?? "USER",
        pendingActionId: input.pendingActionId ?? null,
        metadata: input.metadata ?? null,
        text: input.text,
        status: "IN_CONTEXT",
      })
      .onConflictDoNothing();
  },

  async listRecentInContext(
    assistantId: string,
    options: ListRecentContextOptions,
  ): Promise<AssistantContextEntry[]> {
    // 0 explicitly disables dialog memory so no prior turns are loaded or sent to LLMs.
    if (options.ttlMinutes <= 0) return [];

    const now = options.now ?? new Date();
    const cutoff = new Date(now.getTime() - options.ttlMinutes * 60_000);
    const limit = Math.max(1, Math.floor(options.limit ?? CONTEXT_WINDOW_LIMIT));

    const rows = await getDb()
      .select()
      .from(assistantContext)
      .where(
        and(
          eq(assistantContext.assistantId, assistantId),
          eq(assistantContext.status, "IN_CONTEXT"),
          gte(assistantContext.createdAt, cutoff),
        ),
      )
      .orderBy(desc(assistantContext.createdAt), desc(assistantContext.id))
      .limit(limit);

    return rows.reverse();
  },

  async archiveOutsideWindow(executor: DbExecutor, assistantId: string, keepIds: string[]): Promise<void> {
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

    await executor.update(assistantContext).set({ status: "ARCHIVED" }).where(condition);
  },

  async listWindowIds(executor: DbExecutor, assistantId: string, limit = CONTEXT_WINDOW_LIMIT): Promise<string[]> {
    const rows = await executor
      .select({ id: assistantContext.id })
      .from(assistantContext)
      .where(and(eq(assistantContext.assistantId, assistantId), eq(assistantContext.status, "IN_CONTEXT")))
      .orderBy(desc(assistantContext.createdAt), desc(assistantContext.id))
      .limit(limit);
    return rows.map((row) => row.id);
  },
};
