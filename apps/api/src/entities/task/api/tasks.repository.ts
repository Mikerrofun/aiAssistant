import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/entities/assistant-context/api/assistant-context.repository";
import { getDb } from "@/shared/db/client";
import { projects, tasks } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import type {
  CreateTaskInput,
  FindSimilarTasksInput,
  ListTasksFilter,
  SimilarActiveTask,
  TaskRecord,
  TaskStatus,
  TaskWithProjectRecord,
  UpdateTaskInput,
} from "../model/types";

const DEFAULT_SIMILAR_LIMIT = 5;
const DEFAULT_MIN_TRGM_SIMILARITY = 0.45;
const FTS_MIN_TRGM_OVERLAP = 0.3;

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

function mapTaskRow(row: typeof tasks.$inferSelect): TaskRecord {
  return {
    ...row,
    dueTime: normalizeDbTime(row.dueTime),
  };
}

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
    if (input.projectIds && input.projectIds.length > 0) {
      scopeConditions.push(inArray(tasks.projectId, input.projectIds));
    } else if (input.projectId) {
      scopeConditions.push(eq(tasks.projectId, input.projectId));
    }

    const matchCondition = or(strongFtsMatch, sql`${trgmScore} >= ${minSimilarity}`);

    const rows = await getDb()
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        title: tasks.title,
        assignee: tasks.assignee,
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
      dueTime: normalizeDbTime(row.dueTime),
      score: Number(row.score) || 0,
    }));
  },

  async findById(id: string, executor: DbExecutor = getDb()): Promise<TaskRecord | null> {
    const [row] = await executor
      .select()
      .from(tasks)
      .where(eq(tasks.id, id))
      .limit(1);
    return row ? mapTaskRow(row) : null;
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
      conditions.push(
        eq(projects.isActive, true),
        isNull(projects.archivedAt),
        or(
          isNull(projects.parentId),
          and(eq(parent.isActive, true), isNull(parent.archivedAt)),
        )!,
      );
    }

    const rootPriorityRank = sql`CASE COALESCE(${parent.priority}, ${projects.priority}) WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END`;
    const taskPriorityRank = sql`CASE ${tasks.priority} WHEN 'URGENT' THEN 0 ELSE 1 END`;
    const dueDateNullsLast = sql`${tasks.dueDate} IS NULL`;
    const dueTimeNullsLast = sql`${tasks.dueTime} IS NULL`;

    const rows = await db
      .select({
        task: tasks,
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
      .returning();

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
      .returning();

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
      .returning();

    return updated ? mapTaskRow(updated) : null;
  },
};
