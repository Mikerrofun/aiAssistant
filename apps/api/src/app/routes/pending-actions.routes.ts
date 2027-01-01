import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { pendingActionsRepository } from "@/entities/pending-action/api/pending-actions.repository";
import type {
  PendingActionStatus,
  ReminderCreatePayload,
  TaskCreatePayload,
} from "@/entities/pending-action/model/types";
import { projectsRepository } from "@/entities/project/api/projects.repository";
import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import { tasksRepository } from "@/entities/task/api/tasks.repository";
import { userSettingsRepository } from "@/entities/user-settings/api/user-settings.repository";
import { getMainAssistantOrThrow } from "@/features/assistant/assistant-run/model/process-run";
import {
  revalidateManualReminderDraft,
  revalidateManualTaskDraft,
} from "@/features/assistant/command-run";
import { getDb } from "@/shared/db/client";
import { pendingActions } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import { serializeReminder } from "./reminders.routes";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const statusQuerySchema = z.enum([
  "NEEDS_CLARIFICATION",
  "PENDING",
  "APPLIED",
  "CANCELLED",
  "EXPIRED",
]);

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

const patchPendingActionSchema = z.object({
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  projectId: z.string().uuid("Некорректный проект").nullable().optional(),
  taskId: z.string().uuid("Некорректная задача").nullable().optional(),
  owner: z.string().nullable().optional(),
  assignee: z.string().nullable().optional(),
  nextStep: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  dueTime: z.string().nullable().optional(),
  dateApproximate: z.boolean().optional(),
  priority: z.enum(["NORMAL", "URGENT"]).optional(),
  reminder: reminderDraftSchema,
});

function assertUuid(
  id: string,
  code = "pending_action_not_found",
  message = "Действие не найдено",
): void {
  if (!UUID_REGEX.test(id)) {
    throw new AppError(code, 404, message);
  }
}

export function registerPendingActionsRoutes(app: FastifyInstance): void {
  app.get("/api/pending-actions", async (request, reply) => {
    const assistant = await getMainAssistantOrThrow();
    const query = request.query as {
      status?: string;
      runId?: string;
      includeExpired?: string;
    };

    let status: PendingActionStatus | undefined;
    if (query.status) {
      const parsedStatus = statusQuerySchema.safeParse(query.status);
      if (!parsedStatus.success) {
        throw new AppError("invalid_query", 400, "Некорректный статус действия");
      }
      status = parsedStatus.data;
    }

    if (query.runId) {
      assertUuid(query.runId, "invalid_run_id", "Некорректный идентификатор запуска");
    }

    const items = await pendingActionsRepository.list(assistant.id, {
      status,
      runId: query.runId,
      includeExpired: query.includeExpired === "true",
    });

    return reply.send({ pendingActions: items });
  });

  app.get("/api/pending-actions/:id", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const item = await pendingActionsRepository.findById(getDb(), params.id);
    if (!item) {
      throw new AppError("pending_action_not_found", 404, "Действие не найдено");
    }

    const now = new Date();
    if (
      (item.status === "PENDING" || item.status === "NEEDS_CLARIFICATION") &&
      item.expiresAt.getTime() <= now.getTime()
    ) {
      await getDb()
        .update(pendingActions)
        .set({ status: "EXPIRED", resolvedAt: now, updatedAt: now })
        .where(eq(pendingActions.id, item.id));
      item.status = "EXPIRED";
      item.resolvedAt = now;
    }

    return reply.send({ pendingAction: item });
  });

  app.patch("/api/pending-actions/:id", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const parsed = patchPendingActionSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_pending_action_patch",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные черновика",
      );
    }

    const db = getDb();
    const existing = await pendingActionsRepository.findById(db, params.id);
    if (!existing) {
      throw new AppError("pending_action_not_found", 404, "Действие не найдено");
    }

    const now = new Date();
    if (
      (existing.status === "PENDING" || existing.status === "NEEDS_CLARIFICATION") &&
      existing.expiresAt.getTime() <= now.getTime()
    ) {
      await db
        .update(pendingActions)
        .set({ status: "EXPIRED", resolvedAt: now, updatedAt: now })
        .where(eq(pendingActions.id, existing.id));
      throw new AppError("pending_action_expired", 409, "Срок действия подтверждения истёк");
    }

    if (existing.status !== "PENDING" && existing.status !== "NEEDS_CLARIFICATION") {
      throw new AppError(
        "pending_action_not_editable",
        409,
        "Это действие уже завершено и не может быть изменено",
      );
    }

    let draftUpdate: {
      payload: Record<string, unknown>;
      status: "PENDING" | "NEEDS_CLARIFICATION";
      candidates: typeof existing.candidates;
      clarificationQuestion: string | null;
    };

    if (existing.actionType === "task.create") {
      const [activeProjects, timezone] = await Promise.all([
        projectsRepository.listActiveForRouting(),
        userSettingsRepository.getTimezone(),
      ]);
      draftUpdate = revalidateManualTaskDraft({
        currentPayload: existing.payload as unknown as TaskCreatePayload,
        patch: parsed.data,
        projects: activeProjects,
        currentCandidates: existing.candidates,
        timezone,
      });
    } else if (existing.actionType === "reminder.create") {
      const currentPayload = existing.payload as unknown as ReminderCreatePayload;
      const targetTaskId =
        parsed.data.taskId !== undefined ? parsed.data.taskId : currentPayload.taskId;
      const timezone = await userSettingsRepository.getTimezone();

      const resolvedTask = targetTaskId
        ? await tasksRepository.findActiveTaskWithProjectById(targetTaskId, db)
        : null;
      const pendingByTask = resolvedTask
        ? await remindersRepository.listPendingByTaskIds([resolvedTask.id], db)
        : new Map();
      const existingReminder = resolvedTask
        ? ((pendingByTask.get(resolvedTask.id) ?? []).find(
            (reminder: { kind: string }) => reminder.kind !== "OVERDUE_3_DAYS",
          ) ?? null)
        : null;

      draftUpdate = revalidateManualReminderDraft({
        currentPayload,
        patch: {
          taskId: parsed.data.taskId,
          reminder: parsed.data.reminder,
        },
        resolvedTask,
        existingReminder,
        currentCandidates: existing.candidates,
        now,
        timezone,
      });
    } else {
      throw new AppError(
        "unsupported_action_type",
        400,
        `Редактирование ${existing.actionType} пока не поддерживается`,
      );
    }

    const updated = await pendingActionsRepository.updateDraft(db, existing.id, draftUpdate);

    if (!updated) {
      throw new AppError(
        "pending_action_not_editable",
        409,
        "Действие уже было изменено или завершено",
      );
    }

    return reply.send({ pendingAction: updated });
  });

  app.post("/api/pending-actions/:id/confirm", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const timezone = await userSettingsRepository.getTimezone();
    const result = await pendingActionsRepository.confirm(params.id, new Date(), timezone);
    return reply.send({
      pendingAction: result.pendingAction,
      createdEntity: result.createdEntity
        ? {
            ...result.createdEntity,
            reminders: result.createdEntity.reminders.map(serializeReminder),
          }
        : null,
      createdReminder: result.createdReminder
        ? {
            reminder: serializeReminder(result.createdReminder.reminder),
            taskId: result.createdReminder.taskId,
            taskTitle: result.createdReminder.taskTitle,
            replacedReminderId: result.createdReminder.replacedReminderId,
            reminders: result.createdReminder.reminders.map(serializeReminder),
          }
        : null,
    });
  });

  app.post("/api/pending-actions/:id/cancel", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const pendingAction = await pendingActionsRepository.cancel(params.id);
    return reply.send({ pendingAction });
  });
}
