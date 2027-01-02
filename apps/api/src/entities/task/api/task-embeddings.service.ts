import {
  EMBEDDING_BATCH_SIZE,
  getEmbeddingConfig,
  type EmbeddingConfig,
} from "@/integrations/embeddings/config";
import { openRouterEmbeddingsClient } from "@/integrations/embeddings/openrouter-embeddings";
import type { EmbeddingsClient } from "@/integrations/embeddings/types";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
import { buildTaskEmbeddingText } from "../lib/task-embedding-text";
import type { TaskEmbeddingBackfillResult, TaskEmbeddingSourceRecord } from "../model/types";
import { tasksRepository } from "./tasks.repository";

export type TaskEmbeddingsServiceDeps = {
  tasks: {
    listActiveTasksNeedingEmbedding: () => Promise<TaskEmbeddingSourceRecord[]>;
    setEmbedding: (
      id: string,
      input: { embedding: readonly number[]; model: string },
    ) => Promise<void>;
  };
  embeddings: EmbeddingsClient;
  getConfig: () => EmbeddingConfig;
};

const defaultDeps: TaskEmbeddingsServiceDeps = {
  tasks: tasksRepository,
  embeddings: openRouterEmbeddingsClient,
  getConfig: getEmbeddingConfig,
};

export async function backfillMissingActiveTaskEmbeddings(
  deps: TaskEmbeddingsServiceDeps = defaultDeps,
): Promise<TaskEmbeddingBackfillResult> {
  let config: EmbeddingConfig;
  let candidates: TaskEmbeddingSourceRecord[];

  try {
    config = deps.getConfig();
    candidates = await deps.tasks.listActiveTasksNeedingEmbedding();
  } catch (error) {
    const meta = extractErrorMeta(error);
    console.warn("[task-embeddings] lazy backfill setup failed:", meta.message);
    recordError({
      source: "embeddings",
      stage: "embeddings.backfill",
      code: meta.code,
      message: meta.message,
      severity: "error",
      details: meta.details,
    });
    return { attempted: 0, updated: 0, failed: true, error: meta.message };
  }

  if (candidates.length === 0) {
    return { attempted: 0, updated: 0, failed: false };
  }

  const prepared = candidates
    .map((source) => ({
      id: source.id,
      text: buildTaskEmbeddingText(source),
    }))
    .filter((item) => item.text.length > 0);

  const attempted = prepared.length;
  if (attempted === 0) {
    return { attempted: 0, updated: 0, failed: false };
  }

  let updated = 0;
  const failedTaskIds: string[] = [];
  let lastError: string | undefined;

  for (let offset = 0; offset < prepared.length; offset += EMBEDDING_BATCH_SIZE) {
    const batch = prepared.slice(offset, offset + EMBEDDING_BATCH_SIZE);
    try {
      const response = await deps.embeddings.embedTexts(
        batch.map((item) => item.text),
        config,
      );

      for (let i = 0; i < batch.length; i++) {
        await deps.tasks.setEmbedding(batch[i].id, {
          embedding: response.embeddings[i],
          model: config.model,
        });
        updated += 1;
      }
    } catch (error) {
      const meta = extractErrorMeta(error);
      const batchTaskIds = batch.map((item) => item.id);
      failedTaskIds.push(...batchTaskIds);
      lastError = meta.message;
      console.warn(
        `[task-embeddings] backfill batch failed (${batchTaskIds.length} tasks), skipping failed tasks for this iteration:`,
        meta.message,
      );
      recordError({
        source: "embeddings",
        stage: "embeddings.backfill",
        code: meta.code,
        message: meta.message,
        severity: "error",
        details: {
          ...meta.details,
          model: config.model,
          batchOffset: offset,
          batchSize: batch.length,
          taskIds: batchTaskIds,
        },
      });
    }
  }

  return {
    attempted,
    updated,
    failed: failedTaskIds.length > 0,
    ...(failedTaskIds.length > 0 ? { failedTaskIds, error: lastError } : {}),
  };
}
