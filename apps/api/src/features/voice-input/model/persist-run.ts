import { and, eq } from "drizzle-orm";
import { assistantContextRepository } from "@/entities/assistant-context/api/assistant-context.repository";
import { CONTEXT_WINDOW_LIMIT } from "@/entities/assistant-context/model/window";
import { getDb } from "@/shared/db/client";
import { assistantCosts, assistantRuns } from "@/shared/db/schema";
import type { AssistantCostBreakdown } from "@/features/assistant/models/types";

export type PersistRunInput = {
  assistantId: string;
  runId: string;
  textBefore: string;
  textAfter: string;
  llmDiff: { input: string; replace: string }[] | null;
  promptVersion: string;
  contentHash: string;
  pipelineStats: Record<string, unknown>;
  costs: AssistantCostBreakdown;
};

export async function persistRun(input: PersistRunInput): Promise<{ createdAt: Date }> {
  return getDb().transaction(async (tx) => {
    const [updated] = await tx
      .update(assistantRuns)
      .set({
        status: "DONE",
        textBefore: input.textBefore,
        textAfter: input.textAfter,
        llmDiff: input.llmDiff,
        promptVersion: input.promptVersion,
        contentHash: input.contentHash,
        pipelineStats: input.pipelineStats,
        error: null,
        updatedAt: new Date(),
      })
      .where(and(eq(assistantRuns.id, input.runId), eq(assistantRuns.status, "PROCESSING")))
      .returning({ createdAt: assistantRuns.createdAt });

    if (!updated) {
      throw new Error("run_not_processing");
    }

    await tx.insert(assistantCosts).values({
      assistantId: input.assistantId,
      runId: input.runId,
      costs: input.costs,
    });

    await assistantContextRepository.insertInContext(tx, {
      assistantId: input.assistantId,
      runId: input.runId,
      text: input.textAfter,
    });

    const keepIds = await assistantContextRepository.listWindowIds(tx, input.assistantId, CONTEXT_WINDOW_LIMIT);
    await assistantContextRepository.archiveOutsideWindow(tx, input.assistantId, keepIds);

    return { createdAt: updated.createdAt };
  });
}
