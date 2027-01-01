import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { projectsRepository } from "@/entities/project/api/projects.repository";
import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import { normalizeReminderDraft } from "@/entities/reminder/lib/compute-remind-at";
import { ensureTaskEmbedding } from "@/entities/task/api/task-embeddings.service";
import { tasksRepository } from "@/entities/task/api/tasks.repository";
import { hasTaskEmbeddingInputChanged } from "@/entities/task/lib/task-embedding-text";
import type { TaskStatus } from "@/entities/task/model/types";
import { userSettingsRepository } from "@/entities/user-settings/api/user-settings.repository";
import { parseValidIsoDate, parseValidTime } from "@/features/assistant/command-run";
import { getDb } from "@/shared/db/client";
import { getWorkspaceMeta } from "@/shared/db/workspace-meta";
import { AppError } from "@/shared/lib/errors";
import { serializeReminder } from "./reminders.routes";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const taskPrioritySchema = z.enum(["NORMAL", "URGENT"]);
const taskStatusSchema = z.enum(["IN_PROGRESS", "COMPLETED", "CANCELLED"]);

const reminderDraftSchema = z
  .object({
    kind: z.preprocess(
      (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
      z.enum(["NONE", "DAY_BEFORE", "ON_DUE_DATE", "CUSTOM"]),
    ),
    remindAt: z.string().nullable().optional(),
    remindTime: z.string().nullable().optional(),
    isApproximate: z.boolean().optional(),
  })
  .nullable()
  .optional();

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
  reminder: reminderDraftSchema,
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

    const remindersByTask = await remindersRepository.listPendingByTaskIds(
      taskList.map((task) => task.id),
    );

    return reply.send({
      tasks: taskList.map((task) => ({
        ...task,
        reminders: (remindersByTask.get(task.id) ?? []).map(serializeReminder),
      })),
    });
  });

  app.get("/api/tasks/meta", async (_request, reply) => {
    const meta = await getWorkspaceMeta();
    return reply.send(meta);
  });

  app.get("/api/tasks/:id", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const task = await tasksRepository.findById(params.id);
    if (!task) {
      throw new AppError("task_not_found", 404, "Задача не найдена");
    }

    const remindersByTask = await remindersRepository.listPendingByTaskIds([task.id]);

    return reply.send({
      task: {
        ...task,
        reminders: (remindersByTask.get(task.id) ?? []).map(serializeReminder),
      },
    });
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
    const reminderDraft = normalizeReminderDraft(parsed.data.reminder);
    const timezone = reminderDraft ? await userSettingsRepository.getTimezone() : undefined;

    const { task, createdReminder } = await getDb().transaction(async (tx) => {
      const createdTask = await tasksRepository.create(tx, {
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

      const appliedReminder =
        reminderDraft && createdTask.status === "IN_PROGRESS"
          ? await remindersRepository.applyDraftForNewTask(tx, {
              taskId: createdTask.id,
              draft: reminderDraft,
              dueDate: createdTask.dueDate,
              dueTime: createdTask.dueTime,
              timezone,
            })
          : null;

      return { task: createdTask, createdReminder: appliedReminder };
    });

    // Best-effort embedding calculation runs strictly after the transaction commits.
    await ensureTaskEmbedding(task.id);

    return reply.status(201).send({
      task: {
        ...task,
        reminders: createdReminder ? [serializeReminder(createdReminder)] : [],
      },
    });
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
    const timezone =
      dueDate !== undefined || dueTime !== undefined
        ? await userSettingsRepository.getTimezone()
        : undefined;

    const result = await getDb().transaction(async (tx) => {
      const existing = await tasksRepository.findById(params.id, tx);
      if (!existing) return null;

      const updated = await tasksRepository.update(tx, params.id, {
        ...parsed.data,
        dueDate,
        dueTime,
      });
      if (!updated) return null;

      const scheduleChanged =
        existing.dueDate !== updated.dueDate || existing.dueTime !== updated.dueTime;

      if (updated.status === "COMPLETED" || updated.status === "CANCELLED") {
        await remindersRepository.cancelPendingByTaskId(tx, updated.id);
      } else if (scheduleChanged) {
        await remindersRepository.syncAutoRemindersForTask(tx, {
          taskId: updated.id,
          dueDate: updated.dueDate,
          dueTime: updated.dueTime,
          timezone,
        });
      }

      const remindersByTask = await remindersRepository.listPendingByTaskIds([updated.id], tx);
      return {
        shouldReembed: hasTaskEmbeddingInputChanged(existing, updated),
        task: {
          ...updated,
          reminders: (remindersByTask.get(updated.id) ?? []).map(serializeReminder),
        },
      };
    });

    if (!result) {
      throw new AppError("task_not_found", 404, "Задача не найдена");
    }

    if (result.shouldReembed) {
      await ensureTaskEmbedding(result.task.id);
    }

    return reply.send({ task: result.task });
  });

  app.post("/api/tasks/:id/status", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const parsed = updateStatusSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError("invalid_status", 400, "Некорректный статус задачи");
    }

    const result = await getDb().transaction(async (tx) => {
      const updated = await tasksRepository.setStatus(tx, params.id, parsed.data.status);
      if (!updated) return null;

      if (parsed.data.status === "COMPLETED" || parsed.data.status === "CANCELLED") {
        await remindersRepository.cancelPendingByTaskId(tx, updated.id);
      }

      const remindersByTask = await remindersRepository.listPendingByTaskIds([updated.id], tx);
      return {
        ...updated,
        reminders: (remindersByTask.get(updated.id) ?? []).map(serializeReminder),
      };
    });

    if (!result) {
      throw new AppError("task_not_found", 404, "Задача не найдена");
    }

    return reply.send({ task: result });
  });
}
