import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/shared/db/client";
import { assistantRuns } from "@/shared/db/schema";
import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import type { LlmEdit } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import type {
  AssistantRun,
  AssistantRunHistoryItem,
  AssistantRunSource,
  AssistantRunStage,
  DoneRunSummary,
} from "../model/types";

export type CreateProcessingRunInput = {
  assistantId: string;
  source: AssistantRunSource;
  stage: AssistantRunStage;
  textBefore: string | null;
};

export type UpdateAfterSpeechToTextInput = {
  textBefore: string;
  costs: AssistantCostBreakdown;
};

export type UpdateAfterValidationInput = {
  textAfter: string;
  llmDiff: LlmEdit[] | null;
  promptVersion: string;
  contentHash: string;
  pipelineStats: PipelineStats | null;
  costs: AssistantCostBreakdown;
};

export type UpdateStageAndCostsInput = {
  stage: AssistantRunStage;
  costs: AssistantCostBreakdown;
  pipelineStats?: PipelineStats | null;
};

export const assistantRunsRepository = {
  async createProcessing(input: CreateProcessingRunInput): Promise<AssistantRun> {
    const [row] = await getDb()
      .insert(assistantRuns)
      .values({
        assistantId: input.assistantId,
        status: "PROCESSING",
        source: input.source,
        stage: input.stage,
        textBefore: input.textBefore,
        costs: {},
      })
      .returning();
    return row;
  },

  async updateAfterSpeechToText(id: string, input: UpdateAfterSpeechToTextInput): Promise<void> {
    const updated = await getDb()
      .update(assistantRuns)
      .set({
        stage: "validation",
        textBefore: input.textBefore,
        costs: input.costs,
      })
      .where(and(eq(assistantRuns.id, id), eq(assistantRuns.status, "PROCESSING")))
      .returning({ id: assistantRuns.id });

    if (updated.length === 0) {
      throw new Error("run_not_processing");
    }
  },

  async updateAfterValidation(id: string, input: UpdateAfterValidationInput): Promise<void> {
    const updated = await getDb()
      .update(assistantRuns)
      .set({
        stage: "routing",
        textAfter: input.textAfter,
        llmDiff: input.llmDiff,
        promptVersion: input.promptVersion,
        contentHash: input.contentHash,
        pipelineStats: input.pipelineStats,
        costs: input.costs,
      })
      .where(and(eq(assistantRuns.id, id), eq(assistantRuns.status, "PROCESSING")))
      .returning({ id: assistantRuns.id });

    if (updated.length === 0) {
      throw new Error("run_not_processing");
    }
  },

  async updateStageAndCosts(id: string, input: UpdateStageAndCostsInput): Promise<void> {
    const updated = await getDb()
      .update(assistantRuns)
      .set({
        stage: input.stage,
        costs: input.costs,
        ...(input.pipelineStats !== undefined ? { pipelineStats: input.pipelineStats } : {}),
      })
      .where(and(eq(assistantRuns.id, id), eq(assistantRuns.status, "PROCESSING")))
      .returning({ id: assistantRuns.id });

    if (updated.length === 0) {
      throw new Error("run_not_processing");
    }
  },

  async failRun(id: string, input: { error: string }): Promise<void> {
    await getDb()
      .update(assistantRuns)
      .set({
        status: "FAILED",
        error: input.error,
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

  async listHistory(assistantId: string, limit: number): Promise<AssistantRunHistoryItem[]> {
    return getDb()
      .select({
        id: assistantRuns.id,
        source: assistantRuns.source,
        stage: assistantRuns.stage,
        status: assistantRuns.status,
        text: assistantRuns.textAfter,
        error: assistantRuns.error,
        createdAt: assistantRuns.createdAt,
      })
      .from(assistantRuns)
      .where(eq(assistantRuns.assistantId, assistantId))
      .orderBy(desc(assistantRuns.createdAt), desc(assistantRuns.id))
      .limit(limit);
  },

  async getHistoryById(assistantId: string, id: string): Promise<AssistantRunHistoryItem | null> {
    const [row] = await getDb()
      .select({
        id: assistantRuns.id,
        source: assistantRuns.source,
        stage: assistantRuns.stage,
        status: assistantRuns.status,
        text: assistantRuns.textAfter,
        error: assistantRuns.error,
        createdAt: assistantRuns.createdAt,
      })
      .from(assistantRuns)
      .where(and(eq(assistantRuns.assistantId, assistantId), eq(assistantRuns.id, id)))
      .limit(1);

    return row ?? null;
  },
};
