import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/shared/db/client";
import { assistantRuns } from "@/shared/db/schema";
import type { AssistantRun, DoneRunSummary } from "../model/types";

export const assistantRunsRepository = {
  async createProcessing(assistantId: string): Promise<AssistantRun> {
    const [row] = await getDb()
      .insert(assistantRuns)
      .values({ assistantId, status: "PROCESSING" })
      .returning();
    return row;
  },

  async failRun(
    id: string,
    input: { error: string; textBefore?: string; pipelineStats?: Record<string, unknown> },
  ): Promise<void> {
    await getDb()
      .update(assistantRuns)
      .set({
        status: "FAILED",
        error: input.error,
        textBefore: input.textBefore ?? null,
        textAfter: null,
        contentHash: null,
        pipelineStats: input.pipelineStats ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(assistantRuns.id, id), eq(assistantRuns.status, "PROCESSING")));
  },

  async listDone(assistantId: string, limit: number): Promise<DoneRunSummary[]> {
    const rows = await getDb()
      .select({
        id: assistantRuns.id,
        text: assistantRuns.textAfter,
        createdAt: assistantRuns.createdAt,
      })
      .from(assistantRuns)
      .where(and(eq(assistantRuns.assistantId, assistantId), eq(assistantRuns.status, "DONE")))
      .orderBy(desc(assistantRuns.createdAt), desc(assistantRuns.id))
      .limit(limit);

    return rows
      .filter((row): row is DoneRunSummary => typeof row.text === "string")
      .map((row) => ({ id: row.id, text: row.text, createdAt: row.createdAt }));
  },

  async getDoneById(assistantId: string, id: string): Promise<DoneRunSummary | null> {
    const [row] = await getDb()
      .select({
        id: assistantRuns.id,
        text: assistantRuns.textAfter,
        createdAt: assistantRuns.createdAt,
      })
      .from(assistantRuns)
      .where(
        and(
          eq(assistantRuns.assistantId, assistantId),
          eq(assistantRuns.id, id),
          eq(assistantRuns.status, "DONE"),
        ),
      )
      .limit(1);

    if (!row || typeof row.text !== "string") return null;
    return { id: row.id, text: row.text, createdAt: row.createdAt };
  },
};
