import { and, desc, eq, inArray } from "drizzle-orm";
import type { DbExecutor } from "@/entities/assistant-context/api/assistant-context.repository";
import { getDb } from "@/shared/db/client";
import { projectNotes, projects } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import type {
  AgreementStatus,
  CreateProjectNoteInput,
  ListProjectNotesOptions,
  ProjectNoteRecord,
  ProjectNoteType,
  SupersedeProjectNoteInput,
  UpdateProjectNoteInput,
} from "../model/types";

function resolveAgreementStatus(
  type: ProjectNoteType,
  requested: AgreementStatus | null | undefined,
): AgreementStatus | null {
  if (type !== "AGREEMENT") {
    return null;
  }
  return requested ?? "TENTATIVE";
}

export const projectNotesRepository = {
  async findById(executor: DbExecutor, id: string): Promise<ProjectNoteRecord | null> {
    const [row] = await executor
      .select()
      .from(projectNotes)
      .where(eq(projectNotes.id, id))
      .limit(1);
    return row ?? null;
  },

  async listByProject(
    projectId: string,
    options?: ListProjectNotesOptions,
  ): Promise<ProjectNoteRecord[]> {
    const db = getDb();
    let projectIds = [projectId];

    if (options?.includeSubprojects) {
      const children = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.parentId, projectId));
      projectIds = [projectId, ...children.map((item) => item.id)];
    }

    const conditions = [inArray(projectNotes.projectId, projectIds)];
    if (!options?.includeArchived) {
      conditions.push(eq(projectNotes.isActive, true));
    }
    if (options?.type) {
      conditions.push(eq(projectNotes.type, options.type));
    }
    if (options?.agreementStatus) {
      conditions.push(eq(projectNotes.agreementStatus, options.agreementStatus));
    }

    return db
      .select()
      .from(projectNotes)
      .where(and(...conditions))
      .orderBy(desc(projectNotes.createdAt), desc(projectNotes.id));
  },

  async create(executor: DbExecutor, input: CreateProjectNoteInput): Promise<ProjectNoteRecord> {
    const title = input.title.trim();
    const content = input.content.trim();
    if (!title || !content) {
      throw new AppError("invalid_project_note", 400, "Укажите заголовок и текст записи");
    }

    const type: ProjectNoteType = input.type ?? "NOTE";
    const agreementStatus = resolveAgreementStatus(type, input.agreementStatus);

    const [created] = await executor
      .insert(projectNotes)
      .values({
        projectId: input.projectId,
        runId: input.runId ?? null,
        title,
        content,
        type,
        agreementStatus,
        isActive: true,
        archivedAt: null,
        metadata: input.metadata ?? null,
      })
      .returning();

    return created;
  },

  async update(
    executor: DbExecutor,
    noteId: string,
    patch: UpdateProjectNoteInput,
  ): Promise<ProjectNoteRecord | null> {
    const updates: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (patch.title !== undefined) {
      const trimmed = patch.title.trim();
      if (!trimmed) {
        throw new AppError("invalid_project_note", 400, "Укажите заголовок записи");
      }
      updates.title = trimmed;
    }
    if (patch.content !== undefined) {
      const trimmed = patch.content.trim();
      if (!trimmed) {
        throw new AppError("invalid_project_note", 400, "Укажите текст записи");
      }
      updates.content = trimmed;
    }
    if (patch.metadata !== undefined) {
      updates.metadata = patch.metadata;
    }

    const [updated] = await executor
      .update(projectNotes)
      .set(updates)
      .where(eq(projectNotes.id, noteId))
      .returning();

    return updated ?? null;
  },

  async confirmAgreement(executor: DbExecutor, noteId: string): Promise<ProjectNoteRecord> {
    const existing = await this.findById(executor, noteId);
    if (!existing) {
      throw new AppError("project_note_not_found", 404, "Запись не найдена");
    }
    if (existing.type !== "AGREEMENT") {
      throw new AppError(
        "not_an_agreement",
        400,
        "Подтвердить можно только запись типа «Договорённость»",
      );
    }
    if (!existing.isActive) {
      throw new AppError(
        "project_note_inactive",
        409,
        "Нельзя подтвердить архивную или заменённую договорённость",
      );
    }
    if (existing.agreementStatus === "CANCELLED" || existing.agreementStatus === "REVISED") {
      throw new AppError(
        "agreement_status_conflict",
        409,
        "Договорённость уже отменена или заменена новой версией",
      );
    }
    if (existing.agreementStatus === "CONFIRMED") {
      return existing;
    }

    const [updated] = await executor
      .update(projectNotes)
      .set({
        agreementStatus: "CONFIRMED",
        updatedAt: new Date(),
      })
      .where(eq(projectNotes.id, noteId))
      .returning();

    return updated;
  },

  async supersede(
    oldNoteId: string,
    newInput: SupersedeProjectNoteInput,
  ): Promise<{ previousNote: ProjectNoteRecord; newNote: ProjectNoteRecord }> {
    return getDb().transaction(async (tx) => {
      const existing = await this.findById(tx, oldNoteId);
      if (!existing) {
        throw new AppError("project_note_not_found", 404, "Запись не найдена");
      }
      if (!existing.isActive) {
        throw new AppError(
          "project_note_inactive",
          409,
          "Запись уже архивирована или заменена новой версией",
        );
      }

      const nextType = newInput.type ?? existing.type;
      const newNote = await this.create(tx, {
        projectId: existing.projectId,
        runId: existing.runId,
        title: newInput.title,
        content: newInput.content,
        type: nextType,
        agreementStatus: newInput.agreementStatus,
        metadata: newInput.metadata !== undefined ? newInput.metadata : existing.metadata,
      });

      const now = new Date();
      const [previousNote] = await tx
        .update(projectNotes)
        .set({
          supersededById: newNote.id,
          isActive: false,
          archivedAt: now,
          updatedAt: now,
          ...(existing.type === "AGREEMENT" ? { agreementStatus: "REVISED" as const } : {}),
        })
        .where(eq(projectNotes.id, oldNoteId))
        .returning();

      return { previousNote, newNote };
    });
  },

  async archive(executor: DbExecutor, noteId: string): Promise<ProjectNoteRecord | null> {
    const now = new Date();
    const [updated] = await executor
      .update(projectNotes)
      .set({
        isActive: false,
        archivedAt: now,
        updatedAt: now,
      })
      .where(eq(projectNotes.id, noteId))
      .returning();

    return updated ?? null;
  },
};
