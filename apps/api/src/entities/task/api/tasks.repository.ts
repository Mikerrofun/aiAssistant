import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/entities/assistant-context/api/assistant-context.repository";
import { getDb } from "@/shared/db/client";
import { projects, tasks } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import {
  TASK_SEARCH_CANDIDATES_MIN_TRGM_SIMILARITY,
  TASK_SEARCH_DEFAULT_MIN_TRGM_SIMILARITY,
  TASK_SEARCH_DUPLICATES_LIMIT,
  TASK_SEARCH_FTS_MIN_TRGM_OVERLAP,
  TASK_SEARCH_TEXT_TOP_K,
  TASK_SEARCH_VECTOR_TOP_K,
} from "../model/config";
import type {
  CreateTaskInput,
  FindSimilarTasksInput,
  ListTasksFilter,
  SimilarActiveTask,
  TaskEmbeddingSourceRecord,
  TaskRecord,
  TaskSearchMode,
  TaskSearchResult,
  TaskStatus,
  TaskWithProjectRecord,
  UpdateTaskInput,
} from "../model/types";

// Explicit projection excludes `embedding` (~16 KB/row for vector(4096)) and its metadata
// so normal task reads, mutations, and HTTP responses never load vector bytes.
export const TASK_BASE_COLUMNS = {
  id: tasks.id,
  projectId: tasks.projectId,
  title: tasks.title,
  description: tasks.description,
  owner: tasks.owner,
  assignee: tasks.assignee,
  nextStep: tasks.nextStep,
  dueDate: tasks.dueDate,
  dueTime: tasks.dueTime,
  dateApproximate: tasks.dateApproximate,
  priority: tasks.priority,
  status: tasks.status,
  completedAt: tasks.completedAt,
  isActive: tasks.isActive,
  createdAt: tasks.createdAt,
  updatedAt: tasks.updatedAt,
};

type TaskBaseRow = {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  owner: string | null;
  assignee: string | null;
  nextStep: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dateApproximate: boolean;
  priority: TaskRecord["priority"];
  status: TaskStatus;
  completedAt: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export function normalizeDbTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(trimmed);
  return match ? `${match[1]}:${match[2]}` : null;
}

function normalizeOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mapTaskRow(row: TaskBaseRow): TaskRecord {
  return {
    ...row,
    dueTime: normalizeDbTime(row.dueTime),
  };
}

function nonArchivedProjectCondition(parent: ReturnType<typeof alias<typeof projects, "parent_project">>) {
  return and(
    eq(projects.isActive, true),
    isNull(projects.archivedAt),
    or(
      isNull(projects.parentId),
      and(eq(parent.isActive, true), isNull(parent.archivedAt)),
    )!,
  )!;
}

function toVectorSqlLiteral(embedding: readonly number[]) {
  return sql`${`[${embedding.join(",")}]`}::vector(4096)`;
}

export const tasksRepository = {
  async listActiveTasksForSearch(
    limit: number,
    executor: DbExecutor = getDb(),
  ): Promise<TaskSearchResult[]> {
    const parent = alias(projects, "parent_project");
    const safeLimit = Math.max(1, Math.floor(limit));

    const rows = await executor
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        projectName: projects.name,
        parentProjectId: parent.id,
        parentProjectName: parent.name,
        title: tasks.title,
        description: tasks.description,
        assignee: tasks.assignee,
        dueDate: tasks.dueDate,
        dueTime: tasks.dueTime,
        status: tasks.status,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(
        and(
          eq(tasks.status, "IN_PROGRESS"),
          eq(tasks.isActive, true),
          nonArchivedProjectCondition(parent),
        ),
      )
      .orderBy(desc(tasks.updatedAt), desc(tasks.createdAt))
      .limit(safeLimit);

    return rows.map((row) => ({
      ...row,
      parentProjectId: row.parentProjectId ?? null,
      parentProjectName: row.parentProjectName ?? null,
      dueTime: normalizeDbTime(row.dueTime),
      score: 1,
      searchSource: "text" as const,
    }));
  },

  async findActiveTasksByText(
    input: {
      query: string;
      mode: TaskSearchMode;
      projectId?: string | null;
      projectIds?: readonly string[];
      limit?: number;
      minTrgmSimilarity?: number;
    },
    executor: DbExecutor = getDb(),
  ): Promise<TaskSearchResult[]> {
    const query = input.query.trim();
    if (!query) return [];

    const parent = alias(projects, "parent_project");
    const defaultLimit =
      input.mode === "duplicates" ? TASK_SEARCH_DUPLICATES_LIMIT : TASK_SEARCH_TEXT_TOP_K;
    const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? defaultLimit)));

    const ftsVector = sql`to_tsvector('russian', coalesce(${tasks.title}, '') || ' ' || coalesce(${tasks.description}, ''))`;
    const ftsQuery = sql`plainto_tsquery('russian', ${query})`;
    const ftsMatch = sql`${ftsVector} @@ ${ftsQuery}`;
    const ftsRank = sql<number>`ts_rank_cd(${ftsVector}, ${ftsQuery})`;

    const trgmScore =
      input.mode === "duplicates"
        ? sql<number>`GREATEST(
            similarity(${tasks.title}, ${query}),
            word_similarity(${query}, ${tasks.title}),
            word_similarity(${query}, coalesce(${tasks.description}, ''))
          )`
        : sql<number>`GREATEST(
            similarity(${tasks.title}, ${query}),
            word_similarity(${query}, ${tasks.title}),
            word_similarity(${query}, coalesce(${tasks.description}, '')),
            word_similarity(${query}, coalesce(${tasks.assignee}, ''))
          )`;

    const minSimilarity =
      input.minTrgmSimilarity ??
      (input.mode === "duplicates"
        ? TASK_SEARCH_DEFAULT_MIN_TRGM_SIMILARITY
        : TASK_SEARCH_CANDIDATES_MIN_TRGM_SIMILARITY);

    // Duplicates mode requires trigram overlap even on FTS hits so single shared words do not
    // trigger false warnings; candidates mode keeps FTS recall broad for short queries.
    const effectiveFtsMatch =
      input.mode === "duplicates"
        ? sql`${ftsMatch} AND ${trgmScore} >= ${TASK_SEARCH_FTS_MIN_TRGM_OVERLAP}`
        : ftsMatch;

    const combinedScore = sql<number>`LEAST(
      1.0,
      GREATEST(
        ${trgmScore},
        CASE WHEN ${effectiveFtsMatch} THEN GREATEST(0.55, LEAST(1.0, ${ftsRank} * 2.0)) ELSE 0 END
      )
    )::double precision`;

    const scopeConditions = [
      eq(tasks.status, "IN_PROGRESS"),
      eq(tasks.isActive, true),
      nonArchivedProjectCondition(parent),
    ];

    if (input.projectIds && input.projectIds.length > 0) {
      scopeConditions.push(inArray(tasks.projectId, [...input.projectIds]));
    } else if (input.projectId) {
      scopeConditions.push(eq(tasks.projectId, input.projectId));
    }

    const matchCondition = or(effectiveFtsMatch, sql`${trgmScore} >= ${minSimilarity}`);

    const rows = await executor
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        projectName: projects.name,
        parentProjectId: parent.id,
        parentProjectName: parent.name,
        title: tasks.title,
        description: tasks.description,
        assignee: tasks.assignee,
        dueDate: tasks.dueDate,
        dueTime: tasks.dueTime,
        status: tasks.status,
        score: combinedScore,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(and(...scopeConditions, matchCondition))
      .orderBy(desc(combinedScore), desc(tasks.updatedAt))
      .limit(limit);

    return rows.map((row) => ({
      ...row,
      parentProjectId: row.parentProjectId ?? null,
      parentProjectName: row.parentProjectName ?? null,
      dueTime: normalizeDbTime(row.dueTime),
      score: Number(row.score) || 0,
      searchSource: "text" as const,
    }));
  },

  async findActiveTasksByVector(
    input: {
      embedding: readonly number[];
      projectIds?: readonly string[];
      limit?: number;
      minSimilarity?: number;
    },
    executor: DbExecutor = getDb(),
  ): Promise<TaskSearchResult[]> {
    if (input.embedding.length === 0) return [];

    const parent = alias(projects, "parent_project");
    const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? TASK_SEARCH_VECTOR_TOP_K)));
    const vectorLiteral = toVectorSqlLiteral(input.embedding);
    const distance = sql`${tasks.embedding} <=> ${vectorLiteral}`;
    const cosineSimilarity = sql<number>`(1.0 - (${distance}))::double precision`;

    const conditions = [
      eq(tasks.status, "IN_PROGRESS"),
      eq(tasks.isActive, true),
      isNotNull(tasks.embedding),
      nonArchivedProjectCondition(parent),
    ];

    if (input.projectIds && input.projectIds.length > 0) {
      conditions.push(inArray(tasks.projectId, [...input.projectIds]));
    }
    if (input.minSimilarity !== undefined) {
      conditions.push(sql`${cosineSimilarity} >= ${input.minSimilarity}`);
    }

    const rows = await executor
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        projectName: projects.name,
        parentProjectId: parent.id,
        parentProjectName: parent.name,
        title: tasks.title,
        description: tasks.description,
        assignee: tasks.assignee,
        dueDate: tasks.dueDate,
        dueTime: tasks.dueTime,
        status: tasks.status,
        score: cosineSimilarity,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(and(...conditions))
      .orderBy(asc(distance), desc(tasks.updatedAt))
      .limit(limit);

    return rows.map((row) => ({
      ...row,
      parentProjectId: row.parentProjectId ?? null,
      parentProjectName: row.parentProjectName ?? null,
      dueTime: normalizeDbTime(row.dueTime),
      score: Number(row.score) || 0,
      searchSource: "vector" as const,
    }));
  },

  async findSimilarActiveTasks(input: FindSimilarTasksInput): Promise<SimilarActiveTask[]> {
    const items = await this.findActiveTasksByText({
      query: input.query,
      mode: "duplicates",
      projectId: input.projectId,
      projectIds: input.projectIds,
      limit: input.limit ?? TASK_SEARCH_DUPLICATES_LIMIT,
      minTrgmSimilarity: input.minTrgmSimilarity,
    });
    return items.map((item) => ({
      id: item.id,
      projectId: item.projectId,
      title: item.title,
      assignee: item.assignee,
      dueDate: item.dueDate,
      dueTime: item.dueTime,
      status: item.status,
      score: item.score,
    }));
  },

  async findEmbeddingSourceById(
    id: string,
    executor: DbExecutor = getDb(),
  ): Promise<TaskEmbeddingSourceRecord | null> {
    const parent = alias(projects, "parent_project");
    const [row] = await executor
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        projectName: projects.name,
        parentProjectId: parent.id,
        parentProjectName: parent.name,
        title: tasks.title,
        description: tasks.description,
        assignee: tasks.assignee,
        embeddingModel: tasks.embeddingModel,
        embeddingContentHash: tasks.embeddingContentHash,
        hasEmbedding: sql<boolean>`${tasks.embedding} IS NOT NULL`,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(eq(tasks.id, id))
      .limit(1);

    if (!row) return null;
    return {
      ...row,
      parentProjectId: row.parentProjectId ?? null,
      parentProjectName: row.parentProjectName ?? null,
      hasEmbedding: Boolean(row.hasEmbedding),
    };
  },

  async listActiveTasksNeedingEmbedding(
    model: string,
    executor: DbExecutor = getDb(),
  ): Promise<TaskEmbeddingSourceRecord[]> {
    const parent = alias(projects, "parent_project");
    const rows = await executor
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        projectName: projects.name,
        parentProjectId: parent.id,
        parentProjectName: parent.name,
        title: tasks.title,
        description: tasks.description,
        assignee: tasks.assignee,
        embeddingModel: tasks.embeddingModel,
        embeddingContentHash: tasks.embeddingContentHash,
        hasEmbedding: sql<boolean>`${tasks.embedding} IS NOT NULL`,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(
        and(
          eq(tasks.status, "IN_PROGRESS"),
          eq(tasks.isActive, true),
          nonArchivedProjectCondition(parent),
          or(
            isNull(tasks.embedding),
            sql`${tasks.embeddingModel} IS DISTINCT FROM ${model}`,
          )!,
        ),
      );

    return rows.map((row) => ({
      ...row,
      parentProjectId: row.parentProjectId ?? null,
      parentProjectName: row.parentProjectName ?? null,
      hasEmbedding: Boolean(row.hasEmbedding),
    }));
  },

  async setEmbedding(
    id: string,
    input: { embedding: readonly number[]; model: string; contentHash: string },
    executor: DbExecutor = getDb(),
  ): Promise<void> {
    await executor
      .update(tasks)
      .set({
        embedding: toVectorSqlLiteral(input.embedding),
        embeddingModel: input.model,
        embeddingContentHash: input.contentHash,
      })
      .where(eq(tasks.id, id));
  },

  async findById(id: string, executor: DbExecutor = getDb()): Promise<TaskRecord | null> {
    const [row] = await executor
      .select(TASK_BASE_COLUMNS)
      .from(tasks)
      .where(eq(tasks.id, id))
      .limit(1);
    return row ? mapTaskRow(row) : null;
  },

  async findActiveTaskWithProjectById(
    id: string,
    executor: DbExecutor = getDb(),
  ): Promise<TaskWithProjectRecord | null> {
    const parent = alias(projects, "parent_project");
    const [row] = await executor
      .select({
        task: TASK_BASE_COLUMNS,
        projectName: projects.name,
        projectPriority: projects.priority,
        parentProjectId: parent.id,
        parentProjectName: parent.name,
        parentProjectPriority: parent.priority,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(
        and(
          eq(tasks.id, id),
          eq(tasks.isActive, true),
          eq(tasks.status, "IN_PROGRESS"),
          nonArchivedProjectCondition(parent),
        ),
      )
      .limit(1);

    if (!row) return null;
    return {
      ...mapTaskRow(row.task),
      projectName: row.projectName,
      projectPriority: row.projectPriority,
      parentProjectId: row.parentProjectId ?? null,
      parentProjectName: row.parentProjectName ?? null,
      parentProjectPriority: row.parentProjectPriority ?? null,
    };
  },

  async list(filter?: ListTasksFilter): Promise<TaskWithProjectRecord[]> {
    const db = getDb();
    const parent = alias(projects, "parent_project");

    const conditions = [eq(tasks.isActive, true)];

    if (filter?.projectId) {
      if (filter.includeSubprojects) {
        const children = await db
          .select({ id: projects.id })
          .from(projects)
          .where(eq(projects.parentId, filter.projectId));
        const ids = [filter.projectId, ...children.map((child) => child.id)];
        conditions.push(inArray(tasks.projectId, ids));
      } else {
        conditions.push(eq(tasks.projectId, filter.projectId));
      }
    }

    if (filter?.status) {
      conditions.push(eq(tasks.status, filter.status));
    }
    if (filter?.assignee) {
      conditions.push(eq(tasks.assignee, filter.assignee.trim()));
    }
    if (filter?.dateFrom) {
      conditions.push(gte(tasks.dueDate, filter.dateFrom));
    }
    if (filter?.dateTo) {
      conditions.push(lte(tasks.dueDate, filter.dateTo));
    }

    if (!filter?.includeArchivedProjects) {
      conditions.push(nonArchivedProjectCondition(parent));
    }

    const rootPriorityRank = sql`CASE COALESCE(${parent.priority}, ${projects.priority}) WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END`;
    const taskPriorityRank = sql`CASE ${tasks.priority} WHEN 'URGENT' THEN 0 ELSE 1 END`;
    const dueDateNullsLast = sql`${tasks.dueDate} IS NULL`;
    const dueTimeNullsLast = sql`${tasks.dueTime} IS NULL`;

    const rows = await db
      .select({
        task: TASK_BASE_COLUMNS,
        projectName: projects.name,
        projectPriority: projects.priority,
        parentProjectId: parent.id,
        parentProjectName: parent.name,
        parentProjectPriority: parent.priority,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(and(...conditions))
      .orderBy(
        asc(rootPriorityRank),
        asc(taskPriorityRank),
        asc(dueDateNullsLast),
        asc(tasks.dueDate),
        asc(dueTimeNullsLast),
        asc(tasks.dueTime),
        desc(tasks.createdAt),
      );

    return rows.map((row) => ({
      ...mapTaskRow(row.task),
      projectName: row.projectName,
      projectPriority: row.projectPriority,
      parentProjectId: row.parentProjectId ?? null,
      parentProjectName: row.parentProjectName ?? null,
      parentProjectPriority: row.parentProjectPriority ?? null,
    }));
  },

  async countActiveByProject(): Promise<Map<string, number>> {
    const rows = await getDb()
      .select({
        projectId: tasks.projectId,
        count: sql<number>`count(*)::int`,
      })
      .from(tasks)
      .where(and(eq(tasks.isActive, true), eq(tasks.status, "IN_PROGRESS")))
      .groupBy(tasks.projectId);

    return new Map(rows.map((row) => [row.projectId, Number(row.count) || 0]));
  },

  async create(executor: DbExecutor, input: CreateTaskInput): Promise<TaskRecord> {
    const title = input.title.trim();
    if (!title) {
      throw new AppError("invalid_task", 400, "Укажите название задачи");
    }

    const status = input.status ?? "IN_PROGRESS";
    const dueDate = normalizeOptionalText(input.dueDate) ?? null;
    const dueTime = dueDate ? normalizeDbTime(input.dueTime) : null;
    const dateApproximate = dueDate ? input.dateApproximate === true : false;

    const [created] = await executor
      .insert(tasks)
      .values({
        projectId: input.projectId,
        title,
        description: normalizeOptionalText(input.description) ?? null,
        owner: normalizeOptionalText(input.owner) ?? null,
        assignee: normalizeOptionalText(input.assignee) ?? null,
        nextStep: normalizeOptionalText(input.nextStep) ?? null,
        dueDate,
        dueTime,
        dateApproximate,
        priority: input.priority ?? "NORMAL",
        status,
        completedAt: status === "COMPLETED" ? new Date() : null,
        isActive: true,
      })
      .returning(TASK_BASE_COLUMNS);

    return mapTaskRow(created);
  },

  async update(executor: DbExecutor, id: string, patch: UpdateTaskInput): Promise<TaskRecord | null> {
    const existing = await this.findById(id, executor);
    if (!existing) return null;

    const now = new Date();
    const updates: Record<string, unknown> = {
      updatedAt: now,
    };

    if (patch.projectId !== undefined) {
      updates.projectId = patch.projectId;
    }
    if (patch.title !== undefined) {
      const trimmed = patch.title.trim();
      if (!trimmed) {
        throw new AppError("invalid_task", 400, "Укажите название задачи");
      }
      updates.title = trimmed;
    }
    if (patch.description !== undefined) {
      updates.description = normalizeOptionalText(patch.description);
    }
    if (patch.owner !== undefined) {
      updates.owner = normalizeOptionalText(patch.owner);
    }
    if (patch.assignee !== undefined) {
      updates.assignee = normalizeOptionalText(patch.assignee);
    }
    if (patch.nextStep !== undefined) {
      updates.nextStep = normalizeOptionalText(patch.nextStep);
    }

    const nextDueDate =
      patch.dueDate !== undefined ? (normalizeOptionalText(patch.dueDate) ?? null) : existing.dueDate;
    if (patch.dueDate !== undefined) {
      updates.dueDate = nextDueDate;
    }
    if (patch.dueTime !== undefined || patch.dueDate !== undefined) {
      const candidateTime = patch.dueTime !== undefined ? patch.dueTime : existing.dueTime;
      updates.dueTime = nextDueDate ? normalizeDbTime(candidateTime) : null;
    }
    if (patch.dateApproximate !== undefined || patch.dueDate !== undefined) {
      const candidateApprox =
        patch.dateApproximate !== undefined ? patch.dateApproximate : existing.dateApproximate;
      updates.dateApproximate = nextDueDate ? candidateApprox === true : false;
    }
    if (patch.priority !== undefined) {
      updates.priority = patch.priority;
    }
    if (patch.status !== undefined) {
      updates.status = patch.status;
      updates.completedAt =
        patch.status === "COMPLETED" ? (existing.completedAt ?? now) : null;
    }

    const [updated] = await executor
      .update(tasks)
      .set(updates)
      .where(eq(tasks.id, id))
      .returning(TASK_BASE_COLUMNS);

    return updated ? mapTaskRow(updated) : null;
  },

  async setStatus(executor: DbExecutor, id: string, status: TaskStatus): Promise<TaskRecord | null> {
    const existing = await this.findById(id, executor);
    if (!existing) return null;

    const now = new Date();
    const [updated] = await executor
      .update(tasks)
      .set({
        status,
        completedAt: status === "COMPLETED" ? (existing.completedAt ?? now) : null,
        updatedAt: now,
      })
      .where(eq(tasks.id, id))
      .returning(TASK_BASE_COLUMNS);

    return updated ? mapTaskRow(updated) : null;
  },
};
