import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { projectsRepository } from "@/entities/project/api/projects.repository";
import { projectNotesRepository } from "@/entities/project-note/api/project-notes.repository";
import type { AgreementStatus, ProjectNoteType } from "@/entities/project-note/model/types";
import { getDb } from "@/shared/db/client";
import { AppError } from "@/shared/lib/errors";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const noteTypeSchema = z.enum(["NOTE", "DECISION", "AGREEMENT", "MATERIAL", "CONTEXT"]);
const agreementStatusSchema = z.enum(["TENTATIVE", "CONFIRMED", "REVISED", "CANCELLED"]);
const contourSchema = z.enum([
  "PUBLIC_COMMITTEE",
  "COMMERCIAL_STRATECO",
  "EXTRACT_BUSINESS",
  "PERSONAL_FEES",
]);

const metadataSchema = z
  .object({
    participants: z.array(z.string()).optional(),
    meetingDate: z.string().optional(),
    legalStatus: z.string().optional(),
    paymentModel: z.string().optional(),
    contour: contourSchema.optional(),
    links: z.array(z.string()).optional(),
  })
  .nullable()
  .optional();

const createNoteSchema = z.object({
  title: z.string().trim().min(1, "Укажите заголовок").max(300),
  content: z.string().trim().min(1, "Добавьте текст записи").max(20_000),
  type: noteTypeSchema.optional(),
  agreementStatus: agreementStatusSchema.nullable().optional(),
  metadata: metadataSchema,
});

const updateNoteSchema = z.object({
  title: z.string().trim().min(1, "Укажите заголовок").max(300).optional(),
  content: z.string().trim().min(1, "Добавьте текст записи").max(20_000).optional(),
  metadata: metadataSchema,
});

const supersedeNoteSchema = z.object({
  title: z.string().trim().min(1, "Укажите заголовок").max(300),
  content: z.string().trim().min(1, "Добавьте текст записи").max(20_000),
  type: noteTypeSchema.optional(),
  agreementStatus: agreementStatusSchema.nullable().optional(),
  metadata: metadataSchema,
});

function assertUuid(id: string, code: string, message: string): void {
  if (!UUID_REGEX.test(id)) {
    throw new AppError(code, 404, message);
  }
}

export function registerProjectNotesRoutes(app: FastifyInstance): void {
  app.get("/api/projects/:id/notes", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id, "project_not_found", "Проект не найден");

    const project = await projectsRepository.findById(params.id);
    if (!project) {
      throw new AppError("project_not_found", 404, "Проект не найден");
    }

    const query = request.query as {
      type?: string;
      agreementStatus?: string;
      includeSubprojects?: string;
      includeArchived?: string;
    };

    let type: ProjectNoteType | undefined;
    if (query.type) {
      const parsedType = noteTypeSchema.safeParse(query.type);
      if (!parsedType.success) {
        throw new AppError("invalid_query", 400, "Некорректный тип записи");
      }
      type = parsedType.data;
    }

    let agreementStatus: AgreementStatus | undefined;
    if (query.agreementStatus) {
      const parsedStatus = agreementStatusSchema.safeParse(query.agreementStatus);
      if (!parsedStatus.success) {
        throw new AppError("invalid_query", 400, "Некорректный статус договорённости");
      }
      agreementStatus = parsedStatus.data;
    }

    const notes = await projectNotesRepository.listByProject(params.id, {
      includeSubprojects: query.includeSubprojects === "true",
      includeArchived: query.includeArchived === "true",
      type,
      agreementStatus,
    });

    return reply.send({ notes });
  });

  app.post("/api/projects/:id/notes", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id, "project_not_found", "Проект не найден");

    const project = await projectsRepository.findById(params.id);
    if (!project) {
      throw new AppError("project_not_found", 404, "Проект не найден");
    }

    const parsed = createNoteSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_project_note",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные записи",
      );
    }

    const note = await projectNotesRepository.create(getDb(), {
      projectId: params.id,
      title: parsed.data.title,
      content: parsed.data.content,
      type: parsed.data.type,
      agreementStatus: parsed.data.agreementStatus,
      metadata: parsed.data.metadata ?? null,
    });

    return reply.status(201).send({ note });
  });

  app.patch("/api/project-notes/:id", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id, "project_note_not_found", "Запись не найдена");

    const parsed = updateNoteSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_project_note",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные записи",
      );
    }

    const updated = await projectNotesRepository.update(getDb(), params.id, parsed.data);
    if (!updated) {
      throw new AppError("project_note_not_found", 404, "Запись не найдена");
    }

    return reply.send({ note: updated });
  });

  app.post("/api/project-notes/:id/confirm-agreement", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id, "project_note_not_found", "Запись не найдена");

    const note = await projectNotesRepository.confirmAgreement(getDb(), params.id);
    return reply.send({ note });
  });

  app.post("/api/project-notes/:id/supersede", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id, "project_note_not_found", "Запись не найдена");

    const parsed = supersedeNoteSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_project_note",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные новой версии",
      );
    }

    const result = await projectNotesRepository.supersede(params.id, parsed.data);
    return reply.status(201).send(result);
  });

  app.post("/api/project-notes/:id/archive", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id, "project_note_not_found", "Запись не найдена");

    const note = await projectNotesRepository.archive(getDb(), params.id);
    if (!note) {
      throw new AppError("project_note_not_found", 404, "Запись не найдена");
    }

    return reply.send({ note });
  });
}
