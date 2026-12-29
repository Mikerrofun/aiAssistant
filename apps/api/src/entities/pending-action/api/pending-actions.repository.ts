import { eq } from "drizzle-orm";
import type { DbExecutor } from "@/entities/assistant-context/api/assistant-context.repository";
import { pendingActions } from "@/shared/db/schema";
import type { CreatePendingActionInput } from "../model/types";

export const pendingActionsRepository = {
  async findByRunId(executor: DbExecutor, runId: string): Promise<{ id: string } | null> {
    const [row] = await executor
      .select({ id: pendingActions.id })
      .from(pendingActions)
      .where(eq(pendingActions.runId, runId))
      .limit(1);
    return row ?? null;
  },

  async create(executor: DbExecutor, input: CreatePendingActionInput): Promise<{ id: string }> {
    const [row] = await executor
      .insert(pendingActions)
      .values({
        assistantId: input.assistantId,
        runId: input.runId,
        actionType: input.actionType,
        status: input.status,
        payload: input.payload,
        candidates: input.candidates,
        clarificationQuestion: input.clarificationQuestion,
        expiresAt: input.expiresAt,
      })
      .returning({ id: pendingActions.id });

    return row;
  },
};
