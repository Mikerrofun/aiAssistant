import { sql } from "drizzle-orm";
import { getDb, type DbClient } from "./client";

type DbExecutor = Pick<DbClient, "execute">;

export type WorkspaceMeta = {
  tasksMaxUpdatedAt: string | null;
  activeTasksCount: number;
  projectsMaxUpdatedAt: string | null;
  projectsCount: number;
  etag: string;
};

type RawWorkspaceMetaRow = {
  tasks_max_updated_at: Date | string | null;
  active_tasks_count: number | string | null;
  projects_max_updated_at: Date | string | null;
  projects_count: number | string | null;
};

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

export function buildWorkspaceEtag(input: {
  tasksMaxUpdatedAt: string | null;
  activeTasksCount: number;
  projectsMaxUpdatedAt: string | null;
  projectsCount: number;
}): string {
  return [
    input.tasksMaxUpdatedAt ?? "none",
    input.activeTasksCount,
    input.projectsMaxUpdatedAt ?? "none",
    input.projectsCount,
  ].join(":");
}

/**
 * Single aggregate query covering both tasks and projects because archiving a
 * project hides its tasks without touching tasks.updated_at, and project list
 * payloads embed active task counts.
 */
export async function getWorkspaceMeta(executor: DbExecutor = getDb()): Promise<WorkspaceMeta> {
  const result = await executor.execute(sql`
    SELECT
      (SELECT MAX(updated_at) FROM tasks WHERE is_active = true) AS tasks_max_updated_at,
      (SELECT COUNT(*)::int FROM tasks WHERE is_active = true) AS active_tasks_count,
      (SELECT MAX(updated_at) FROM projects) AS projects_max_updated_at,
      (SELECT COUNT(*)::int FROM projects) AS projects_count
  `);

  const row = (result.rows?.[0] ?? {}) as RawWorkspaceMetaRow;
  const tasksMaxUpdatedAt = toIsoOrNull(row.tasks_max_updated_at);
  const activeTasksCount = Number(row.active_tasks_count ?? 0) || 0;
  const projectsMaxUpdatedAt = toIsoOrNull(row.projects_max_updated_at);
  const projectsCount = Number(row.projects_count ?? 0) || 0;

  return {
    tasksMaxUpdatedAt,
    activeTasksCount,
    projectsMaxUpdatedAt,
    projectsCount,
    etag: buildWorkspaceEtag({
      tasksMaxUpdatedAt,
      activeTasksCount,
      projectsMaxUpdatedAt,
      projectsCount,
    }),
  };
}
