import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/shared/db/client";
import { projects } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import type {
  ActiveProjectForRouting,
  CreateProjectInput,
  ProjectRecord,
  UpdateProjectInput,
} from "../model/types";

const priorityOrderSql = sql`CASE ${projects.priority} WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END`;
const parentNullsFirstSql = sql`${projects.parentId} IS NOT NULL`;

function normalizeOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export const projectsRepository = {
  async listActiveForRouting(): Promise<ActiveProjectForRouting[]> {
    const parent = alias(projects, "parent_project");

    return getDb()
      .select({
        id: projects.id,
        parentId: projects.parentId,
        slug: projects.slug,
        name: projects.name,
        description: projects.description,
        profile: projects.profile,
        roleSummary: projects.roleSummary,
        rules: projects.rules,
        priority: projects.priority,
        lifecycle: projects.lifecycle,
      })
      .from(projects)
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(
        and(
          eq(projects.isActive, true),
          isNull(projects.archivedAt),
          or(
            isNull(projects.parentId),
            and(eq(parent.isActive, true), isNull(parent.archivedAt)),
          ),
        ),
      )
      .orderBy(asc(parentNullsFirstSql), asc(priorityOrderSql), asc(projects.name));
  },

  async findById(id: string): Promise<ProjectRecord | null> {
    const [row] = await getDb()
      .select()
      .from(projects)
      .where(eq(projects.id, id))
      .limit(1);
    return row ?? null;
  },

  async listAll(options?: { includeArchived?: boolean }): Promise<ProjectRecord[]> {
    const includeArchived = options?.includeArchived ?? true;
    const whereClause = includeArchived
      ? undefined
      : and(eq(projects.isActive, true), isNull(projects.archivedAt));

    return getDb()
      .select()
      .from(projects)
      .where(whereClause)
      .orderBy(asc(parentNullsFirstSql), asc(priorityOrderSql), asc(projects.name));
  },

  async listSubprojects(
    parentId: string,
    options?: { includeArchived?: boolean },
  ): Promise<ProjectRecord[]> {
    const includeArchived = options?.includeArchived ?? true;
    const conditions = [eq(projects.parentId, parentId)];
    if (!includeArchived) {
      conditions.push(eq(projects.isActive, true), isNull(projects.archivedAt));
    }

    return getDb()
      .select()
      .from(projects)
      .where(and(...conditions))
      .orderBy(asc(priorityOrderSql), asc(projects.name));
  },

  async create(input: CreateProjectInput): Promise<ProjectRecord> {
    const name = input.name.trim();
    if (!name) {
      throw new AppError("invalid_project", 400, "Укажите название проекта");
    }

    const parentId = input.parentId?.trim() || null;
    if (parentId) {
      const parent = await this.findById(parentId);
      if (!parent) {
        throw new AppError("parent_project_not_found", 404, "Родительский проект не найден");
      }
      if (parent.parentId !== null) {
        throw new AppError(
          "invalid_parent_project",
          400,
          "Подпроект можно создать только внутри корневого проекта",
        );
      }
      if (!parent.isActive || parent.archivedAt !== null) {
        throw new AppError(
          "invalid_parent_project",
          400,
          "Нельзя создать подпроект внутри архивного проекта",
        );
      }
    }

    const [created] = await getDb()
      .insert(projects)
      .values({
        parentId,
        slug: normalizeOptionalText(input.slug) ?? null,
        name,
        description: normalizeOptionalText(input.description) ?? null,
        profile: normalizeOptionalText(input.profile) ?? null,
        roleSummary: normalizeOptionalText(input.roleSummary) ?? null,
        rules: normalizeOptionalText(input.rules) ?? null,
        priority: input.priority ?? "P2",
        lifecycle: input.lifecycle ?? "PERMANENT",
        isActive: true,
        archivedAt: null,
      })
      .returning();

    return created;
  },

  async update(id: string, patch: UpdateProjectInput): Promise<ProjectRecord | null> {
    const updates: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (patch.name !== undefined) {
      const trimmed = patch.name.trim();
      if (!trimmed) {
        throw new AppError("invalid_project", 400, "Укажите название проекта");
      }
      updates.name = trimmed;
    }
    if (patch.description !== undefined) {
      updates.description = normalizeOptionalText(patch.description);
    }
    if (patch.profile !== undefined) {
      updates.profile = normalizeOptionalText(patch.profile);
    }
    if (patch.roleSummary !== undefined) {
      updates.roleSummary = normalizeOptionalText(patch.roleSummary);
    }
    if (patch.rules !== undefined) {
      updates.rules = normalizeOptionalText(patch.rules);
    }
    if (patch.priority !== undefined) {
      updates.priority = patch.priority;
    }
    if (patch.lifecycle !== undefined) {
      updates.lifecycle = patch.lifecycle;
    }

    const [updated] = await getDb()
      .update(projects)
      .set(updates)
      .where(eq(projects.id, id))
      .returning();

    return updated ?? null;
  },

  async setArchived(id: string, archived: boolean): Promise<ProjectRecord | null> {
    const now = new Date();
    const [updated] = await getDb()
      .update(projects)
      .set({
        isActive: !archived,
        archivedAt: archived ? now : null,
        updatedAt: now,
      })
      .where(eq(projects.id, id))
      .returning();

    return updated ?? null;
  },
};
