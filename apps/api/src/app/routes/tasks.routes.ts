import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { projectsRepository } from "@/entities/project/api/projects.repository";
import { tasksRepository } from "@/entities/task/api/tasks.repository";
import type { TaskStatus } from "@/entities/task/model/types";
import { parseValidIsoDate, parseValidTime } from "@/features/assistant/command-run";
import { getDb } from "@/shared/db/client";
import { AppError } from "@/shared/lib/errors";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const taskPrioritySchema = z.enum(["NORMAL", "URGENT"]);
const taskStatusSchema = z.enum(["IN_PROGRESS", "COMPLETED", "CANCELLED"]);

const createTaskSchema = z.object({
  projectId: z.string().uuid("Выберите проект"),
  title: z.string().trim().min(1, "Укажите название задачи").max(300),
  description: z.string().nullable().optional(),
  owner: z.string().nullable().optional(),
  assignee: z.string().nullable().optional(),
  nextStep: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  dueTime: z.string().nullable().optional(),
  dateApproximate: z.boolean().optional(),
  priority: taskPrioritySchema.optional(),
  status: taskStatusSchema.optional(),
});

const updateTaskSchema = z.object({
  projectId: z.string().uuid("Некорректный проект").optional(),
  title: z.string().trim().min(1, "Укажите название задачи").max(300).optional(),
  description: z.string().nullable().optional(),
  owner: z.string().nullable().optional(),
  assignee: z.string().nullable().optional(),
  nextStep: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  dueTime: z.string().nullable().optional(),
  dateApproximate: z.boolean().optional(),
  priority: taskPrioritySchema.optional(),
  status: taskStatusSchema.optional(),
});

const updateStatusSchema = z.object({
  status: taskStatusSchema,
});

function assertUuid(id: string, code = "task_not_found", message = "Задача не найдена"): void {
  if (!UUID_REGEX.test(id)) {
    throw new AppError(code, 404, message);
  }
}

async function assertProjectAvailable(projectId: string): Promise<void> {
  const project = await projectsRepository.findById(projectId);
  if (!project) {
    throw new AppError("project_not_found", 404, "Проект не найден");
  }
  if (!project.isActive || project.archivedAt !== null) {
    throw new AppError("project_archived", 400, "Нельзя привязать задачу к архивному проекту");
  }
  if (project.parentId) {
    const parent = await projectsRepository.findById(project.parentId);
    if (!parent || !parent.isActive || parent.archivedAt !== null) {
      throw new AppError(
        "project_archived",
        400,
        "Родительский проект находится в архиве",
      );
    }
  }
}

function validateOptionalDate(raw: string | null | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw.trim() === "") return null;
  const parsed = parseValidIsoDate(raw);
  if (!parsed) {
    throw new AppError("invalid_due_date", 400, "Некорректная дата (ожидается YYYY-MM-DD)");
  }
  return parsed;
}

function validateOptionalTime(raw: string | null | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw.trim() === "") return null;
  const parsed = parseValidTime(raw);
  if (!parsed) {
    throw new AppError("invalid_due_time", 400, "Некорректное время (ожидается HH:mm)");
  }
  return parsed;
}

export function registerTasksRoutes(app: FastifyInstance): void {
  app.get("/api/tasks", async (request, reply) => {
    const query = request.query as {
      projectId?: string;
      includeSubprojects?: string;
      status?: string;
      assignee?: string;
      dateFrom?: string;
      dateTo?: string;
      includeArchivedProjects?: string;
    };

    if (query.projectId) {
      assertUuid(query.projectId, "invalid_project_id", "Некорректный идентификатор проекта");
    }

    let status: TaskStatus | undefined;
    if (query.status) {
      const parsedStatus = taskStatusSchema.safeParse(query.status);
      if (!parsedStatus.success) {
        throw new AppError("invalid_query", 400, "Некорректный статус задачи");
      }
      status = parsedStatus.data;
    }

    const dateFrom = query.dateFrom ? validateOptionalDate(query.dateFrom) ?? undefined : undefined;
    const dateTo = query.dateTo ? validateOptionalDate(query.dateTo) ?? undefined : undefined;

    const taskList = await tasksRepository.list({
      projectId: query.projectId,
      includeSubprojects: query.includeSubprojects === "true",
      status,
      assignee: query.assignee?.trim() || undefined,
      dateFrom,
      dateTo,
      includeArchivedProjects: query.includeArchivedProjects === "true",
    });

    return reply.send({ tasks: taskList });
  });

  app.get("/api/tasks/:id", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const task = await tasksRepository.findById(params.id);
    if (!task) {
      throw new AppError("task_not_found", 404, "Задача не найдена");
    }

    return reply.send({ task });
  });

  app.post("/api/tasks", async (request, reply) => {
    const parsed = createTaskSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_task",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные задачи",
      );
    }

    await assertProjectAvailable(parsed.data.projectId);
    const dueDate = validateOptionalDate(parsed.data.dueDate) ?? null;
    const dueTime = validateOptionalTime(parsed.data.dueTime) ?? null;

    const task = await tasksRepository.create(getDb(), {
      projectId: parsed.data.projectId,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      owner: parsed.data.owner ?? null,
      assignee: parsed.data.assignee ?? null,
      nextStep: parsed.data.nextStep ?? null,
      dueDate,
      dueTime,
      dateApproximate: parsed.data.dateApproximate ?? false,
      priority: parsed.data.priority ?? "NORMAL",
      status: parsed.data.status ?? "IN_PROGRESS",
    });

    return reply.status(201).send({ task });
  });

  app.patch("/api/tasks/:id", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const parsed = updateTaskSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_task",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные задачи",
      );
    }

    if (parsed.data.projectId) {
      await assertProjectAvailable(parsed.data.projectId);
    }

    const dueDate = validateOptionalDate(parsed.data.dueDate);
    const dueTime = validateOptionalTime(parsed.data.dueTime);

    const updated = await tasksRepository.update(getDb(), params.id, {
      ...parsed.data,
      dueDate,
      dueTime,
    });
    if (!updated) {
      throw new AppError("task_not_found", 404, "Задача не найдена");
    }

    return reply.send({ task: updated });
  });

  app.post("/api/tasks/:id/status", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const parsed = updateStatusSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError("invalid_status", 400, "Некорректный статус задачи");
    }

    const updated = await tasksRepository.setStatus(getDb(), params.id, parsed.data.status);
    if (!updated) {
      throw new AppError("task_not_found", 404, "Задача не найдена");
    }

    return reply.send({ task: updated });
  });
}
