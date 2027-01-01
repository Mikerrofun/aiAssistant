import {
  EMBEDDING_BATCH_SIZE,
  getEmbeddingConfig,
  type EmbeddingConfig,
} from "@/integrations/embeddings/config";
import { openRouterEmbeddingsClient } from "@/integrations/embeddings/openrouter-embeddings";
import type { EmbeddingsClient } from "@/integrations/embeddings/types";
import { buildTaskEmbeddingText, computeTaskEmbeddingHash } from "../lib/task-embedding-text";
import type { TaskEmbeddingBackfillResult, TaskEmbeddingSourceRecord } from "../model/types";
import { tasksRepository } from "./tasks.repository";

export type TaskEmbeddingsServiceDeps = {
  tasks: {
    findEmbeddingSourceById: (id: string) => Promise<TaskEmbeddingSourceRecord | null>;
    listActiveTasksNeedingEmbedding: (model: string) => Promise<TaskEmbeddingSourceRecord[]>;
    setEmbedding: (
      id: string,
      input: { embedding: readonly number[]; model: string; contentHash: string },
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

export async function ensureTaskEmbedding(
  taskId: string,
  deps: TaskEmbeddingsServiceDeps = defaultDeps,
): Promise<{ updated: boolean; skipped: boolean; failed: boolean }> {
  try {
    const config = deps.getConfig();
    const source = await deps.tasks.findEmbeddingSourceById(taskId);
    if (!source) {
      return { updated: false, skipped: true, failed: false };
    }

    const text = buildTaskEmbeddingText(source);
    if (!text) {
      return { updated: false, skipped: true, failed: false };
    }

    const contentHash = computeTaskEmbeddingHash(text);
    if (
      source.hasEmbedding &&
      source.embeddingModel === config.model &&
      source.embeddingContentHash === contentHash
    ) {
      return { updated: false, skipped: true, failed: false };
    }

    const result = await deps.embeddings.embedText(text, config);
    await deps.tasks.setEmbedding(taskId, {
      embedding: result.embedding,
      model: config.model,
      contentHash,
    });
    return { updated: true, skipped: false, failed: false };
  } catch (error) {
    console.warn(
      `[task-embeddings] failed to update embedding for task ${taskId}:`,
      error instanceof Error ? error.message : error,
    );
    return { updated: false, skipped: false, failed: true };
  }
}

export async function backfillMissingActiveTaskEmbeddings(
  deps: TaskEmbeddingsServiceDeps = defaultDeps,
): Promise<TaskEmbeddingBackfillResult> {
  let attempted = 0;
  let updated = 0;

  try {
    const config = deps.getConfig();
    const candidates = await deps.tasks.listActiveTasksNeedingEmbedding(config.model);
    if (candidates.length === 0) {
      return { attempted: 0, updated: 0, failed: false };
    }

    const prepared = candidates
      .map((source) => {
        const text = buildTaskEmbeddingText(source);
        return {
          id: source.id,
          text,
          contentHash: computeTaskEmbeddingHash(text),
        };
      })
      .filter((item) => item.text.length > 0);

    attempted = prepared.length;
    if (prepared.length === 0) {
      return { attempted: 0, updated: 0, failed: false };
    }

    for (let offset = 0; offset < prepared.length; offset += EMBEDDING_BATCH_SIZE) {
      const batch = prepared.slice(offset, offset + EMBEDDING_BATCH_SIZE);
      const response = await deps.embeddings.embedTexts(
        batch.map((item) => item.text),
        config,
      );

      for (let i = 0; i < batch.length; i++) {
        await deps.tasks.setEmbedding(batch[i].id, {
          embedding: response.embeddings[i],
          model: config.model,
          contentHash: batch[i].contentHash,
        });
        updated += 1;
      }
    }

    return { attempted, updated, failed: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[task-embeddings] lazy backfill failed, falling back to text search:", message);
    return { attempted, updated, failed: true, error: message };
  }
}
