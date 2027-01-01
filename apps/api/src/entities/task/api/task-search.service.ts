import { getEmbeddingConfig, type EmbeddingConfig } from "@/integrations/embeddings/config";
import { openRouterEmbeddingsClient } from "@/integrations/embeddings/openrouter-embeddings";
import type { EmbeddingsClient } from "@/integrations/embeddings/types";
import { fuseTaskSearchWithRrf } from "../lib/rrf";
import {
  TASK_SEARCH_CANDIDATES_LIMIT,
  TASK_SEARCH_DUPLICATES_LIMIT,
  TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY,
  TASK_SEARCH_TEXT_TOP_K,
  TASK_SEARCH_VECTOR_TOP_K,
} from "../model/config";
import type {
  SearchActiveTasksInput,
  SearchActiveTasksResult,
  TaskEmbeddingBackfillResult,
  TaskSearchMode,
  TaskSearchResult,
} from "../model/types";
import { backfillMissingActiveTaskEmbeddings } from "./task-embeddings.service";
import { tasksRepository } from "./tasks.repository";

export type TaskSearchServiceDeps = {
  tasks: {
    listActiveTasksForSearch?: (limit: number) => Promise<TaskSearchResult[]>;
    findActiveTasksByText: (input: {
      query: string;
      mode: TaskSearchMode;
      projectId?: string | null;
      projectIds?: readonly string[];
      limit?: number;
      minTrgmSimilarity?: number;
    }) => Promise<TaskSearchResult[]>;
    findActiveTasksByVector: (input: {
      embedding: readonly number[];
      projectIds?: readonly string[];
      limit?: number;
      minSimilarity?: number;
    }) => Promise<TaskSearchResult[]>;
  };
  embeddings: EmbeddingsClient;
  getConfig: () => EmbeddingConfig;
  backfillMissing: () => Promise<TaskEmbeddingBackfillResult>;
};

const defaultDeps: TaskSearchServiceDeps = {
  tasks: tasksRepository,
  embeddings: openRouterEmbeddingsClient,
  getConfig: getEmbeddingConfig,
  backfillMissing: () => backfillMissingActiveTaskEmbeddings(),
};

export async function searchActiveTasks(
  input: SearchActiveTasksInput,
  deps: TaskSearchServiceDeps = defaultDeps,
): Promise<SearchActiveTasksResult> {
  const query = input.query.trim();
  if (!query) {
    return {
      items: [],
      usedVectorSearch: false,
      backfill: { attempted: 0, updated: 0, failed: false },
    };
  }

  const limit =
    input.limit ??
    (input.mode === "duplicates" ? TASK_SEARCH_DUPLICATES_LIMIT : TASK_SEARCH_CANDIDATES_LIMIT);

  // Fast path: when total active non-archived tasks fit within the candidate limit (<= 15),
  // hand them straight to the LLM with zero embedding API calls or search overhead.
  if (input.mode === "candidates" && deps.tasks.listActiveTasksForSearch) {
    const allActive = await deps.tasks.listActiveTasksForSearch(limit + 1);
    if (allActive.length <= limit) {
      return {
        items: allActive,
        usedVectorSearch: false,
        backfill: { attempted: 0, updated: 0, failed: false },
      };
    }
  }

  // Candidates mode always scans all active non-archived tasks; router projectId acts only as a soft RRF boost.
  const scopeProjectIds =
    input.mode === "duplicates"
      ? input.projectIds && input.projectIds.length > 0
        ? input.projectIds
        : input.projectId
          ? [input.projectId]
          : undefined
      : undefined;

  const backfill = await deps.backfillMissing();

  const textPromise = deps.tasks.findActiveTasksByText({
    query,
    mode: input.mode,
    projectIds: scopeProjectIds,
    limit: Math.max(limit, TASK_SEARCH_TEXT_TOP_K),
    minTrgmSimilarity: input.minTrgmSimilarity,
  });

  const vectorPromise: Promise<{ items: TaskSearchResult[]; usedVector: boolean }> =
    backfill.failed
      ? Promise.resolve({ items: [], usedVector: false })
      : (async () => {
          try {
            const config = deps.getConfig();
            const queryVec = await deps.embeddings.embedText(query, config);
            const vectorItems = await deps.tasks.findActiveTasksByVector({
              embedding: queryVec.embedding,
              projectIds: scopeProjectIds,
              limit: Math.max(limit, TASK_SEARCH_VECTOR_TOP_K),
              minSimilarity:
                input.mode === "duplicates"
                  ? TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY
                  : undefined,
            });
            return { items: vectorItems, usedVector: true };
          } catch (error) {
            console.warn(
              "[task-search] vector branch failed, falling back to FTS + pg_trgm:",
              error instanceof Error ? error.message : error,
            );
            return { items: [], usedVector: false };
          }
        })();

  const [textItems, vectorResult] = await Promise.all([textPromise, vectorPromise]);

  if (!vectorResult.usedVector) {
    return {
      items: textItems.slice(0, limit),
      usedVectorSearch: false,
      backfill,
    };
  }

  const fused = fuseTaskSearchWithRrf({
    vectorItems: vectorResult.items,
    textItems,
    limit,
    boostProjectId: input.mode === "candidates" ? input.projectId : null,
    boostProjectIds: input.mode === "candidates" ? input.projectIds : undefined,
    boostProjectCandidateIds: input.mode === "candidates" ? input.projectCandidateIds : undefined,
    preserveSimilarityScore: input.mode === "duplicates",
  });

  return {
    items: fused,
    usedVectorSearch: true,
    backfill,
  };
}
