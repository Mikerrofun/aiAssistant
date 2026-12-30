import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { getDb } from "@/shared/db/client";
import { tasks } from "@/shared/db/schema";
import type { FindSimilarTasksInput, SimilarActiveTask } from "../model/types";

const DEFAULT_SIMILAR_LIMIT = 5;
const DEFAULT_MIN_TRGM_SIMILARITY = 0.45;
const FTS_MIN_TRGM_OVERLAP = 0.3;

export const tasksRepository = {
  async findSimilarActiveTasks(input: FindSimilarTasksInput): Promise<SimilarActiveTask[]> {
    const query = input.query.trim();
    if (!query) return [];

    const limit = Math.max(1, Math.min(20, Math.floor(input.limit ?? DEFAULT_SIMILAR_LIMIT)));
    const minSimilarity = input.minTrgmSimilarity ?? DEFAULT_MIN_TRGM_SIMILARITY;

    const ftsVector = sql`to_tsvector('russian', coalesce(${tasks.title}, '') || ' ' || coalesce(${tasks.description}, ''))`;
    const ftsQuery = sql`plainto_tsquery('russian', ${query})`;
    const ftsMatch = sql`${ftsVector} @@ ${ftsQuery}`;
    const ftsRank = sql<number>`ts_rank_cd(${ftsVector}, ${ftsQuery})`;
    const trgmScore = sql<number>`GREATEST(
      similarity(${tasks.title}, ${query}),
      word_similarity(${query}, ${tasks.title}),
      word_similarity(${query}, coalesce(${tasks.description}, ''))
    )`;
    // Require meaningful trigram overlap even on FTS hits so single shared words do not flag false duplicates.
    const strongFtsMatch = sql`${ftsMatch} AND ${trgmScore} >= ${FTS_MIN_TRGM_OVERLAP}`;
    const combinedScore = sql<number>`LEAST(
      1.0,
      GREATEST(
        ${trgmScore},
        CASE WHEN ${strongFtsMatch} THEN GREATEST(0.55, LEAST(1.0, ${ftsRank} * 2.0)) ELSE 0 END
      )
    )::double precision`;

    const scopeConditions = [eq(tasks.status, "IN_PROGRESS"), eq(tasks.isActive, true)];
    if (input.projectId) {
      scopeConditions.push(eq(tasks.projectId, input.projectId));
    } else if (input.projectIds && input.projectIds.length > 0) {
      scopeConditions.push(inArray(tasks.projectId, input.projectIds));
    }

    const matchCondition = or(strongFtsMatch, sql`${trgmScore} >= ${minSimilarity}`);

    const rows = await getDb()
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        title: tasks.title,
        dueDate: tasks.dueDate,
        dueTime: tasks.dueTime,
        status: tasks.status,
        score: combinedScore,
      })
      .from(tasks)
      .where(and(...scopeConditions, matchCondition))
      .orderBy(desc(combinedScore), desc(tasks.updatedAt))
      .limit(limit);

    return rows.map((row) => ({
      ...row,
      score: Number(row.score) || 0,
    }));
  },
};
