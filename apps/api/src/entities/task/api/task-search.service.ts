import { getEmbeddingConfig, type EmbeddingConfig } from "@/integrations/embeddings/config";
import { openRouterEmbeddingsClient } from "@/integrations/embeddings/openrouter-embeddings";
import type { EmbeddingsClient } from "@/integrations/embeddings/types";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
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

  const backfill = await deps.backfillMissing();

  // Duplicates mode: simplified semantic-only check with strict cosine similarity floor (>= 0.8).
  // Tasks that failed backfill keep embedding IS NULL and are naturally skipped in this iteration.
  if (input.mode === "duplicates") {
    const scopeProjectIds =
      input.projectIds && input.projectIds.length > 0
        ? input.projectIds
        : input.projectId
          ? [input.projectId]
          : undefined;

    try {
      const config = deps.getConfig();
      const queryVec = await deps.embeddings.embedText(query, config);
      const vectorItems = await deps.tasks.findActiveTasksByVector({
        embedding: queryVec.embedding,
        projectIds: scopeProjectIds,
        limit,
        minSimilarity: TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY,
      });

      return {
        items: vectorItems,
        usedVectorSearch: true,
        backfill,
      };
    } catch (error) {
      const meta = extractErrorMeta(error);
      console.warn("[task-search] duplicates vector search failed, returning no duplicates:", meta.message);
      recordError({
        source: "task_search",
        stage: "task_search.duplicates",
        code: meta.code,
        message: meta.message,
        severity: "error",
        details: {
          ...meta.details,
          mode: "duplicates",
          queryLength: query.length,
        },
      });
      return {
        items: [],
        usedVectorSearch: false,
        backfill,
      };
    }
  }

  // Candidates mode always scans all active non-archived tasks; router projectId acts only as a soft RRF boost.
  // Even if part of backfill failed, tasks with existing embeddings still participate in vector search,
  // while unembedded tasks remain searchable via FTS + pg_trgm.
  const textPromise = deps.tasks.findActiveTasksByText({
    query,
    mode: "candidates",
    limit: Math.max(limit, TASK_SEARCH_TEXT_TOP_K),
    minTrgmSimilarity: input.minTrgmSimilarity,
  });

  const vectorPromise: Promise<{ items: TaskSearchResult[]; usedVector: boolean }> = (async () => {
    try {
      const config = deps.getConfig();
      const queryVec = await deps.embeddings.embedText(query, config);
      const vectorItems = await deps.tasks.findActiveTasksByVector({
        embedding: queryVec.embedding,
        limit: Math.max(limit, TASK_SEARCH_VECTOR_TOP_K),
      });
      return { items: vectorItems, usedVector: true };
    } catch (error) {
      const meta = extractErrorMeta(error);
      console.warn("[task-search] vector branch failed, falling back to FTS + pg_trgm:", meta.message);
      recordError({
        source: "task_search",
        stage: "task_search.candidates",
        code: meta.code,
        message: meta.message,
        severity: "error",
        details: {
          ...meta.details,
          mode: "candidates",
          queryLength: query.length,
        },
      });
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
    boostProjectId: input.projectId,
    boostProjectIds: input.projectIds,
    boostProjectCandidateIds: input.projectCandidateIds,
  });

  return {
    items: fused,
    usedVectorSearch: true,
    backfill,
  };
}
