import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import {
  computeRemindAt,
  normalizeReminderDraft,
  parseRemindAtIso,
} from "@/entities/reminder/lib/compute-remind-at";
import type { ReminderKind, ReminderRecord, ReminderStatus } from "@/entities/reminder/model/types";
import { tasksRepository } from "@/entities/task/api/tasks.repository";
import { userSettingsRepository } from "@/entities/user-settings/api/user-settings.repository";
import { getDb } from "@/shared/db/client";
import { AppError } from "@/shared/lib/errors";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reminderStatusSchema = z.enum(["PENDING", "SENT", "CANCELLED"]);
const reminderKindInputSchema = z.enum(["NONE", "DAY_BEFORE", "ON_DUE_DATE", "CUSTOM"]);

const createReminderSchema = z.object({
  kind: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
    reminderKindInputSchema,
  ),
  remindAt: z.string().nullable().optional(),
  remindTime: z.string().nullable().optional(),
  isApproximate: z.boolean().optional(),
});

const patchReminderSchema = z.object({
  kind: z
    .preprocess(
      (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
      z.enum(["DAY_BEFORE", "ON_DUE_DATE", "CUSTOM"]),
    )
    .optional(),
  remindAt: z.string().nullable().optional(),
  remindTime: z.string().nullable().optional(),
  isApproximate: z.boolean().optional(),
});

function assertUuid(id: string, code = "reminder_not_found", message = "Напоминание не найдено"): void {
  if (!UUID_REGEX.test(id)) {
    throw new AppError(code, 404, message);
  }
}

export function serializeReminder(reminder: ReminderRecord) {
  return {
    id: reminder.id,
    taskId: reminder.taskId,
    kind: reminder.kind,
    remindAt: reminder.remindAt.toISOString(),
    isApproximate: reminder.isApproximate,
    status: reminder.status,
    sentAt: reminder.sentAt ? reminder.sentAt.toISOString() : null,
    createdAt: reminder.createdAt.toISOString(),
  };
}

export function registerRemindersRoutes(app: FastifyInstance): void {
  app.get("/api/reminders", async (request, reply) => {
    const query = request.query as { taskId?: string; status?: string };

    if (query.taskId) {
      assertUuid(query.taskId, "invalid_task_id", "Некорректный идентификатор задачи");
    }

    let status: ReminderStatus | undefined;
    if (query.status) {
      const parsedStatus = reminderStatusSchema.safeParse(query.status.toUpperCase());
      if (!parsedStatus.success) {
        throw new AppError("invalid_query", 400, "Некорректный статус напоминания");
      }
      status = parsedStatus.data;
    }

    const items = await remindersRepository.listWithTaskDetails({
      taskId: query.taskId,
      status,
    });

    return reply.send({
      reminders: items.map((item) => ({
        ...serializeReminder(item),
        taskTitle: item.taskTitle,
        taskDueDate: item.taskDueDate,
        taskDueTime: item.taskDueTime,
        taskStatus: item.taskStatus,
        projectId: item.projectId,
        projectName: item.projectName,
        parentProjectId: item.parentProjectId,
        parentProjectName: item.parentProjectName,
      })),
    });
  });

  app.post("/api/tasks/:taskId/reminders", async (request, reply) => {
    const params = request.params as { taskId: string };
    assertUuid(params.taskId, "task_not_found", "Задача не найдена");

    const parsed = createReminderSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_reminder",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные напоминания",
      );
    }

    const task = await tasksRepository.findById(params.taskId);
    if (!task || !task.isActive) {
      throw new AppError("task_not_found", 404, "Задача не найдена");
    }
    if (task.status !== "IN_PROGRESS") {
      throw new AppError(
        "task_not_active",
        400,
        "Нельзя создать напоминание для завершённой или отменённой задачи",
      );
    }

    const normalized = normalizeReminderDraft(parsed.data);
    if (!normalized) {
      throw new AppError("invalid_reminder", 400, "Укажите корректное время напоминания");
    }

    const timezone = await userSettingsRepository.getTimezone();
    const now = new Date();
    const computed = computeRemindAt({
      draft: normalized,
      dueDate: task.dueDate,
      dueTime: task.dueTime,
      now,
      timezone,
    });

    if (!computed) {
      throw new AppError(
        "reminder_in_past",
        400,
        "Время напоминания должно быть в будущем",
      );
    }

    const created = await remindersRepository.create(getDb(), {
      taskId: task.id,
      kind: computed.kind,
      remindAt: computed.remindAt,
      isApproximate: computed.isApproximate,
      status: "PENDING",
    });

    return reply.status(201).send({ reminder: serializeReminder(created) });
  });

  app.patch("/api/reminders/:id", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const parsed = patchReminderSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_reminder",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные напоминания",
      );
    }

    const db = getDb();
    const existing = await remindersRepository.findById(params.id, db);
    if (!existing) {
      throw new AppError("reminder_not_found", 404, "Напоминание не найдено");
    }
    if (existing.status !== "PENDING") {
      throw new AppError(
        "reminder_not_editable",
        409,
        "Редактировать можно только активное напоминание",
      );
    }

    const task = await tasksRepository.findById(existing.taskId, db);
    if (!task) {
      throw new AppError("task_not_found", 404, "Связанная задача не найдена");
    }

    const timezone = await userSettingsRepository.getTimezone();
    const now = new Date();
    const nextKind: ReminderKind = parsed.data.kind ?? existing.kind;
    let nextRemindAt = existing.remindAt;
    let nextIsApproximate =
      parsed.data.isApproximate !== undefined ? parsed.data.isApproximate : existing.isApproximate;

    if (parsed.data.remindAt !== undefined && parsed.data.remindAt !== null) {
      const explicit = parseRemindAtIso(parsed.data.remindAt, timezone);
      if (!explicit) {
        throw new AppError("invalid_reminder_time", 400, "Некорректный формат даты и времени");
      }
      if (explicit.getTime() <= now.getTime()) {
        throw new AppError("reminder_in_past", 400, "Время напоминания должно быть в будущем");
      }
      nextRemindAt = explicit;
      if (parsed.data.isApproximate === undefined) {
        nextIsApproximate = false;
      }
    } else if (parsed.data.kind !== undefined || parsed.data.remindTime !== undefined) {
      if (nextKind === "OVERDUE_3_DAYS") {
        throw new AppError("invalid_reminder", 400, "Недопустимый тип напоминания");
      }
      const computed = computeRemindAt({
        draft: {
          kind: nextKind,
          remindTime: parsed.data.remindTime ?? null,
          isApproximate: parsed.data.isApproximate,
        },
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        now,
        timezone,
      });
      if (!computed) {
        throw new AppError(
          "reminder_in_past",
          400,
          "Время напоминания должно быть в будущем",
        );
      }
      nextRemindAt = computed.remindAt;
      nextIsApproximate = computed.isApproximate;
    } else if (nextRemindAt.getTime() <= now.getTime()) {
      throw new AppError("reminder_in_past", 400, "Время напоминания должно быть в будущем");
    }

    const updated = await remindersRepository.update(db, params.id, {
      kind: nextKind,
      remindAt: nextRemindAt,
      isApproximate: nextIsApproximate,
    });

    return reply.send({ reminder: serializeReminder(updated) });
  });

  app.post("/api/reminders/:id/cancel", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const cancelled = await remindersRepository.cancelById(getDb(), params.id);
    return reply.send({ reminder: serializeReminder(cancelled) });
  });
}
