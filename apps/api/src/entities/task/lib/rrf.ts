import {
  TASK_SEARCH_PROJECT_BOOST,
  TASK_SEARCH_PROJECT_CANDIDATE_BOOST,
  TASK_SEARCH_RRF_K,
} from "../model/config";
import type { TaskSearchResult, TaskSearchSource } from "../model/types";

export type FuseTaskSearchInput = {
  vectorItems: readonly TaskSearchResult[];
  textItems: readonly TaskSearchResult[];
  limit: number;
  k?: number;
  boostProjectId?: string | null;
  boostProjectIds?: readonly string[];
  boostProjectCandidateIds?: readonly string[];
  projectBoost?: number;
  projectCandidateBoost?: number;
  /**
   * When true, preserves calibrated [0, 1] similarity scores (max of vector/text scores)
   * while still ranking by RRF. Used by duplicates mode where callers apply a similarity floor.
   */
  preserveSimilarityScore?: boolean;
};

type AccumulatedEntry = {
  item: TaskSearchResult;
  rrfScore: number;
  vectorRank: number | null;
  textRank: number | null;
  vectorScore: number | null;
  textScore: number | null;
};

export function fuseTaskSearchWithRrf(input: FuseTaskSearchInput): TaskSearchResult[] {
  const k = input.k ?? TASK_SEARCH_RRF_K;
  const projectBoost = input.projectBoost ?? TASK_SEARCH_PROJECT_BOOST;
  const projectCandidateBoost = input.projectCandidateBoost ?? TASK_SEARCH_PROJECT_CANDIDATE_BOOST;

  const primaryProjectIds = new Set<string>();
  if (input.boostProjectId) primaryProjectIds.add(input.boostProjectId);
  if (input.boostProjectIds) {
    for (const id of input.boostProjectIds) {
      if (id) primaryProjectIds.add(id);
    }
  }
  const candidateProjectIds = new Set<string>();
  if (input.boostProjectCandidateIds) {
    for (const id of input.boostProjectCandidateIds) {
      if (id && !primaryProjectIds.has(id)) candidateProjectIds.add(id);
    }
  }

  const byId = new Map<string, AccumulatedEntry>();

  input.vectorItems.forEach((item, index) => {
    const rank = index + 1;
    const contribution = 1 / (k + rank);
    const existing = byId.get(item.id);
    if (existing) {
      existing.rrfScore += contribution;
      existing.vectorRank = existing.vectorRank ?? rank;
      existing.vectorScore = Math.max(existing.vectorScore ?? 0, item.score);
    } else {
      byId.set(item.id, {
        item,
        rrfScore: contribution,
        vectorRank: rank,
        textRank: null,
        vectorScore: item.score,
        textScore: null,
      });
    }
  });

  input.textItems.forEach((item, index) => {
    const rank = index + 1;
    const contribution = 1 / (k + rank);
    const existing = byId.get(item.id);
    if (existing) {
      existing.rrfScore += contribution;
      existing.textRank = existing.textRank ?? rank;
      existing.textScore = Math.max(existing.textScore ?? 0, item.score);
    } else {
      byId.set(item.id, {
        item,
        rrfScore: contribution,
        vectorRank: null,
        textRank: rank,
        vectorScore: null,
        textScore: item.score,
      });
    }
  });

  const ranked = Array.from(byId.values()).map((entry) => {
    let boost = 0;
    if (primaryProjectIds.has(entry.item.projectId)) {
      boost = projectBoost;
    } else if (candidateProjectIds.has(entry.item.projectId)) {
      boost = projectCandidateBoost;
    }

    const rrfScore = entry.rrfScore + boost;
    const searchSource: TaskSearchSource =
      entry.vectorRank !== null && entry.textRank !== null
        ? "hybrid"
        : entry.vectorRank !== null
          ? "vector"
          : "text";

    const score = input.preserveSimilarityScore
      ? Math.max(entry.vectorScore ?? 0, entry.textScore ?? 0)
      : rrfScore;

    return {
      entry,
      rrfScore,
      result: {
        ...entry.item,
        score,
        searchSource,
      } satisfies TaskSearchResult,
    };
  });

  ranked.sort((left, right) => {
    if (right.rrfScore !== left.rrfScore) {
      return right.rrfScore - left.rrfScore;
    }
    const leftVector = left.entry.vectorRank ?? Number.POSITIVE_INFINITY;
    const rightVector = right.entry.vectorRank ?? Number.POSITIVE_INFINITY;
    if (leftVector !== rightVector) {
      return leftVector - rightVector;
    }
    const leftText = left.entry.textRank ?? Number.POSITIVE_INFINITY;
    const rightText = right.entry.textRank ?? Number.POSITIVE_INFINITY;
    if (leftText !== rightText) {
      return leftText - rightText;
    }
    return left.result.id.localeCompare(right.result.id);
  });

  return ranked.slice(0, Math.max(0, input.limit)).map((item) => item.result);
}
