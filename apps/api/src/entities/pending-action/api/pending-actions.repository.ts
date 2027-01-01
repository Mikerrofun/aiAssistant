import { and, desc, eq, gt, inArray, lte } from "drizzle-orm";
import type { DbExecutor } from "@/entities/assistant-context/api/assistant-context.repository";
import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import { computeRemindAt, normalizeReminderDraft } from "@/entities/reminder/lib/compute-remind-at";
import type { ReminderRecord } from "@/entities/reminder/model/types";
import { ensureTaskEmbedding } from "@/entities/task/api/task-embeddings.service";
import { tasksRepository } from "@/entities/task/api/tasks.repository";
import type { TaskRecord } from "@/entities/task/model/types";
import { getDb } from "@/shared/db/client";
import { pendingActions, projects } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import type {
  CreatePendingActionInput,
  PendingActionCandidate,
  PendingActionRecord,
  PendingActionStatus,
  ReminderCreatePayload,
  TaskCreatePayload,
  TaskMissingField,
  UpdatePendingActionDraftInput,
} from "../model/types";

const OPEN_STATUSES: PendingActionStatus[] = ["PENDING", "NEEDS_CLARIFICATION"];

function mapPendingActionRow(row: typeof pendingActions.$inferSelect): PendingActionRecord {
  return {
    ...row,
    candidates: Array.isArray(row.candidates)
      ? (row.candidates as PendingActionCandidate[])
      : [],
  };
}

function asTaskCreatePayload(raw: Record<string, unknown>): TaskCreatePayload {
  return {
    title: typeof raw.title === "string" ? raw.title.trim() || null : null,
    description: typeof raw.description === "string" ? raw.description.trim() || null : null,
    projectId: typeof raw.projectId === "string" ? raw.projectId.trim() || null : null,
    projectName: typeof raw.projectName === "string" ? raw.projectName.trim() || null : null,
    parentProjectId:
      typeof raw.parentProjectId === "string" ? raw.parentProjectId.trim() || null : null,
    parentProjectName:
      typeof raw.parentProjectName === "string" ? raw.parentProjectName.trim() || null : null,
    owner: typeof raw.owner === "string" ? raw.owner.trim() || null : null,
    assignee: typeof raw.assignee === "string" ? raw.assignee.trim() || null : null,
    nextStep: typeof raw.nextStep === "string" ? raw.nextStep.trim() || null : null,
    dueDate: typeof raw.dueDate === "string" ? raw.dueDate.trim() || null : null,
    dueTime: typeof raw.dueTime === "string" ? raw.dueTime.trim() || null : null,
    dateApproximate: raw.dateApproximate === true,
    priority: raw.priority === "URGENT" ? "URGENT" : "NORMAL",
    reminder: normalizeReminderDraft(raw.reminder),
    missingFields: Array.isArray(raw.missingFields)
      ? (raw.missingFields as TaskMissingField[])
      : [],
    warnings: Array.isArray(raw.warnings)
      ? (raw.warnings as TaskCreatePayload["warnings"])
      : [],
  };
}

function asReminderCreatePayload(raw: Record<string, unknown>): ReminderCreatePayload {
  return {
    taskId: typeof raw.taskId === "string" ? raw.taskId.trim() || null : null,
    taskTitle: typeof raw.taskTitle === "string" ? raw.taskTitle.trim() || null : null,
    taskDueDate: typeof raw.taskDueDate === "string" ? raw.taskDueDate.trim() || null : null,
    taskDueTime: typeof raw.taskDueTime === "string" ? raw.taskDueTime.trim() || null : null,
    projectId: typeof raw.projectId === "string" ? raw.projectId.trim() || null : null,
    projectName: typeof raw.projectName === "string" ? raw.projectName.trim() || null : null,
    parentProjectId:
      typeof raw.parentProjectId === "string" ? raw.parentProjectId.trim() || null : null,
    parentProjectName:
      typeof raw.parentProjectName === "string" ? raw.parentProjectName.trim() || null : null,
    reminder: normalizeReminderDraft(raw.reminder),
    resolvedRemindAt:
      typeof raw.resolvedRemindAt === "string" ? raw.resolvedRemindAt.trim() || null : null,
    isApproximate: raw.isApproximate === true,
    operation: raw.operation === "replace" ? "replace" : "create",
    existingReminderId:
      typeof raw.existingReminderId === "string" ? raw.existingReminderId.trim() || null : null,
    existingRemindAt:
      typeof raw.existingRemindAt === "string" ? raw.existingRemindAt.trim() || null : null,
    usedDefaultTime: raw.usedDefaultTime === true,
  };
}

export type ConfirmedTaskWithReminders = TaskRecord & {
  reminders: ReminderRecord[];
};

export type ConfirmedReminderResult = {
  reminder: ReminderRecord;
  taskId: string;
  taskTitle: string;
  replacedReminderId: string | null;
  reminders: ReminderRecord[];
};

export type ConfirmPendingActionResult = {
  pendingAction: PendingActionRecord;
  createdEntity: ConfirmedTaskWithReminders | null;
  createdReminder: ConfirmedReminderResult | null;
  alreadyApplied: boolean;
};

type TxConfirmOutcome =
  | {
      kind: "applied";
      actionType: string;
      pendingAction: PendingActionRecord;
      createdEntity: ConfirmedTaskWithReminders | null;
      createdReminder: ConfirmedReminderResult | null;
      alreadyApplied: boolean;
    }
  | { kind: "not_found" }
  | { kind: "cancelled" }
  | { kind: "expired" }
  | { kind: "incomplete"; message: string }
  | { kind: "invalid_project" }
  | { kind: "invalid_task" }
  | { kind: "reminder_in_past" }
  | { kind: "unsupported_action"; actionType: string };

async function applyTaskCreateInTx(
  tx: DbExecutor,
  locked: typeof pendingActions.$inferSelect,
  now: Date,
  timezone?: string,
): Promise<TxConfirmOutcome> {
  const payload = asTaskCreatePayload(locked.payload);
  const missingFields: TaskMissingField[] = [];
  if (!payload.title) missingFields.push("title");
  if (!payload.projectId) missingFields.push("projectId");
  if (!payload.dueDate) missingFields.push("dueDate");

  if (locked.status === "NEEDS_CLARIFICATION" || missingFields.length > 0) {
    return {
      kind: "incomplete",
      message: `Заполните обязательные поля: ${missingFields.join(", ")}`,
    };
  }

  const [project] = await tx
    .select({
      id: projects.id,
      parentId: projects.parentId,
      isActive: projects.isActive,
      archivedAt: projects.archivedAt,
    })
    .from(projects)
    .where(eq(projects.id, payload.projectId!))
    .limit(1);

  if (!project || !project.isActive || project.archivedAt !== null) {
    return { kind: "invalid_project" };
  }

  if (project.parentId) {
    const [parentProject] = await tx
      .select({
        isActive: projects.isActive,
        archivedAt: projects.archivedAt,
      })
      .from(projects)
      .where(eq(projects.id, project.parentId))
      .limit(1);

    if (!parentProject || !parentProject.isActive || parentProject.archivedAt !== null) {
      return { kind: "invalid_project" };
    }
  }

  const createdTask = await tasksRepository.create(tx, {
    projectId: payload.projectId!,
    title: payload.title!,
    description: payload.description,
    owner: payload.owner,
    assignee: payload.assignee,
    nextStep: payload.nextStep,
    dueDate: payload.dueDate,
    dueTime: payload.dueTime,
    dateApproximate: payload.dateApproximate,
    priority: payload.priority,
    status: "IN_PROGRESS",
  });

  const createdReminder =
    payload.reminder && payload.reminder.kind !== "NONE"
      ? await remindersRepository.applyDraftForNewTask(tx, {
          taskId: createdTask.id,
          draft: payload.reminder,
          dueDate: createdTask.dueDate,
          dueTime: createdTask.dueTime,
          now,
          timezone,
        })
      : null;

  const [updatedAction] = await tx
    .update(pendingActions)
    .set({
      status: "APPLIED",
      resultEntityId: createdTask.id,
      resolvedAt: now,
      updatedAt: now,
    })
    .where(eq(pendingActions.id, locked.id))
    .returning();

  return {
    kind: "applied",
    actionType: "task.create",
    pendingAction: mapPendingActionRow(updatedAction),
    createdEntity: {
      ...createdTask,
      reminders: createdReminder ? [createdReminder] : [],
    },
    createdReminder: null,
    alreadyApplied: false,
  };
}

async function applyReminderCreateInTx(
  tx: DbExecutor,
  locked: typeof pendingActions.$inferSelect,
  now: Date,
  timezone?: string,
): Promise<TxConfirmOutcome> {
  const payload = asReminderCreatePayload(locked.payload);
  if (locked.status === "NEEDS_CLARIFICATION" || !payload.taskId) {
    return {
      kind: "incomplete",
      message: "Выберите задачу для установки напоминания",
    };
  }

  const task = await tasksRepository.findActiveTaskWithProjectById(payload.taskId, tx);
  if (!task) {
    return { kind: "invalid_task" };
  }

  const effectiveDraft =
    payload.reminder && payload.reminder.kind !== "NONE"
      ? payload.reminder
      : payload.resolvedRemindAt
        ? {
            kind: "CUSTOM" as const,
            remindAt: payload.resolvedRemindAt,
            remindTime: null,
            isApproximate: payload.isApproximate,
          }
        : null;

  const computed = computeRemindAt({
    draft: effectiveDraft,
    dueDate: task.dueDate,
    dueTime: task.dueTime,
    now,
    timezone,
  });

  if (!computed) {
    return { kind: "reminder_in_past" };
  }

  const pendingByTask = await remindersRepository.listPendingByTaskIds([task.id], tx);
  // Replace active user reminders without duplicates; OVERDUE_3_DAYS stays untouched.
  const replaceable = (pendingByTask.get(task.id) ?? []).filter(
    (reminder) => reminder.kind !== "OVERDUE_3_DAYS",
  );
  const replacedReminderId = replaceable[0]?.id ?? null;

  for (const existingReminder of replaceable) {
    await remindersRepository.cancelById(tx, existingReminder.id);
  }

  const created = await remindersRepository.create(tx, {
    taskId: task.id,
    kind: computed.kind,
    remindAt: computed.remindAt,
    isApproximate: computed.isApproximate,
    status: "PENDING",
  });

  const refreshedPending = await remindersRepository.listPendingByTaskIds([task.id], tx);
  const [updatedAction] = await tx
    .update(pendingActions)
    .set({
      status: "APPLIED",
      resultEntityId: created.id,
      resolvedAt: now,
      updatedAt: now,
    })
    .where(eq(pendingActions.id, locked.id))
    .returning();

  return {
    kind: "applied",
    actionType: "reminder.create",
    pendingAction: mapPendingActionRow(updatedAction),
    createdEntity: null,
    createdReminder: {
      reminder: created,
      taskId: task.id,
      taskTitle: task.title,
      replacedReminderId,
      reminders: refreshedPending.get(task.id) ?? [created],
    },
    alreadyApplied: false,
  };
}

export const pendingActionsRepository = {
  async findByRunId(executor: DbExecutor, runId: string): Promise<{ id: string } | null> {
    const [row] = await executor
      .select({ id: pendingActions.id })
      .from(pendingActions)
      .where(eq(pendingActions.runId, runId))
      .limit(1);
    return row ?? null;
  },

  async findById(executor: DbExecutor, id: string): Promise<PendingActionRecord | null> {
    const [row] = await executor
      .select()
      .from(pendingActions)
      .where(eq(pendingActions.id, id))
      .limit(1);
    return row ? mapPendingActionRow(row) : null;
  },

  async expireStale(assistantId: string, now: Date = new Date()): Promise<void> {
    await getDb()
      .update(pendingActions)
      .set({
        status: "EXPIRED",
        resolvedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(pendingActions.assistantId, assistantId),
          inArray(pendingActions.status, OPEN_STATUSES),
          lte(pendingActions.expiresAt, now),
        ),
      );
  },

  async list(
    assistantId: string,
    options?: {
      status?: PendingActionStatus;
      runId?: string;
      includeExpired?: boolean;
      now?: Date;
    },
  ): Promise<PendingActionRecord[]> {
    const now = options?.now ?? new Date();
    await this.expireStale(assistantId, now);

    const conditions = [eq(pendingActions.assistantId, assistantId)];
    if (options?.runId) {
      conditions.push(eq(pendingActions.runId, options.runId));
    }

    if (options?.status) {
      conditions.push(eq(pendingActions.status, options.status));
    } else if (options?.includeExpired) {
      conditions.push(inArray(pendingActions.status, [...OPEN_STATUSES, "EXPIRED"]));
    } else {
      conditions.push(
        inArray(pendingActions.status, OPEN_STATUSES),
        gt(pendingActions.expiresAt, now),
      );
    }

    const rows = await getDb()
      .select()
      .from(pendingActions)
      .where(and(...conditions))
      .orderBy(desc(pendingActions.createdAt), desc(pendingActions.id));

    return rows.map(mapPendingActionRow);
  },

  async create(executor: DbExecutor, input: CreatePendingActionInput): Promise<{ id: string }> {
    const [row] = await executor
      .insert(pendingActions)
      .values({
        assistantId: input.assistantId,
        runId: input.runId,
        actionType: input.actionType,
        status: input.status,
        payload: input.payload,
        candidates: input.candidates,
        clarificationQuestion: input.clarificationQuestion,
        expiresAt: input.expiresAt,
      })
      .returning({ id: pendingActions.id });

    return row;
  },

  async updateDraft(
    executor: DbExecutor,
    id: string,
    input: UpdatePendingActionDraftInput,
  ): Promise<PendingActionRecord | null> {
    const updates: Record<string, unknown> = {
      payload: input.payload,
      status: input.status,
      clarificationQuestion: input.clarificationQuestion,
      updatedAt: new Date(),
    };
    if (input.candidates !== undefined) {
      updates.candidates = input.candidates;
    }

    const [updated] = await executor
      .update(pendingActions)
      .set(updates)
      .where(and(eq(pendingActions.id, id), inArray(pendingActions.status, OPEN_STATUSES)))
      .returning();

    return updated ? mapPendingActionRow(updated) : null;
  },

  async cancel(id: string, now: Date = new Date()): Promise<PendingActionRecord> {
    const db = getDb();
    const existing = await this.findById(db, id);
    if (!existing) {
      throw new AppError("pending_action_not_found", 404, "Действие не найдено");
    }
    if (existing.status === "CANCELLED") {
      return existing;
    }
    if (existing.status === "APPLIED") {
      throw new AppError("pending_action_applied", 409, "Действие уже подтверждено");
    }
    if (existing.status === "EXPIRED") {
      throw new AppError("pending_action_expired", 409, "Срок действия истёк");
    }

    const [updated] = await db
      .update(pendingActions)
      .set({
        status: "CANCELLED",
        resolvedAt: now,
        updatedAt: now,
      })
      .where(eq(pendingActions.id, id))
      .returning();

    return mapPendingActionRow(updated);
  },

  async confirm(
    id: string,
    now: Date = new Date(),
    timezone?: string,
  ): Promise<ConfirmPendingActionResult> {
    const outcome: TxConfirmOutcome = await getDb().transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(pendingActions)
        .where(eq(pendingActions.id, id))
        .for("update");

      if (!locked) {
        return { kind: "not_found" as const };
      }

      if (locked.status === "APPLIED") {
        let existingTask: ConfirmedTaskWithReminders | null = null;
        let existingReminderResult: ConfirmedReminderResult | null = null;

        if (locked.actionType === "task.create" && locked.resultEntityId) {
          // Use tasksRepository.findById so `embedding` is never selected on idempotency replay.
          const taskRow = await tasksRepository.findById(locked.resultEntityId, tx);
          if (taskRow) {
            const remindersByTask = await remindersRepository.listPendingByTaskIds([taskRow.id], tx);
            existingTask = {
              ...taskRow,
              reminders: remindersByTask.get(taskRow.id) ?? [],
            };
          }
        } else if (locked.actionType === "reminder.create" && locked.resultEntityId) {
          const reminderRow = await remindersRepository.findById(locked.resultEntityId, tx);
          if (reminderRow) {
            const taskRow = await tasksRepository.findById(reminderRow.taskId, tx);
            const remindersByTask = await remindersRepository.listPendingByTaskIds(
              [reminderRow.taskId],
              tx,
            );
            const payload = asReminderCreatePayload(locked.payload);
            existingReminderResult = {
              reminder: reminderRow,
              taskId: reminderRow.taskId,
              taskTitle: taskRow?.title ?? payload.taskTitle ?? "",
              replacedReminderId: payload.existingReminderId,
              reminders: remindersByTask.get(reminderRow.taskId) ?? [],
            };
          }
        }

        return {
          kind: "applied" as const,
          actionType: locked.actionType,
          pendingAction: mapPendingActionRow(locked),
          createdEntity: existingTask,
          createdReminder: existingReminderResult,
          alreadyApplied: true,
        };
      }

      if (locked.status === "CANCELLED") {
        return { kind: "cancelled" as const };
      }

      if (locked.status === "EXPIRED" || locked.expiresAt.getTime() <= now.getTime()) {
        if (locked.status !== "EXPIRED") {
          await tx
            .update(pendingActions)
            .set({
              status: "EXPIRED",
              resolvedAt: now,
              updatedAt: now,
            })
            .where(eq(pendingActions.id, id));
        }
        return { kind: "expired" as const };
      }

      switch (locked.actionType) {
        case "task.create":
          return applyTaskCreateInTx(tx, locked, now, timezone);
        case "reminder.create":
          return applyReminderCreateInTx(tx, locked, now, timezone);
        default:
          return { kind: "unsupported_action" as const, actionType: locked.actionType };
      }
    });

    switch (outcome.kind) {
      case "applied":
        // Best-effort embedding call runs strictly after commit so OpenRouter I/O never holds FOR UPDATE locks.
        if (
          outcome.actionType === "task.create" &&
          !outcome.alreadyApplied &&
          outcome.createdEntity
        ) {
          await ensureTaskEmbedding(outcome.createdEntity.id);
        }
        return {
          pendingAction: outcome.pendingAction,
          createdEntity: outcome.createdEntity,
          createdReminder: outcome.createdReminder,
          alreadyApplied: outcome.alreadyApplied,
        };
      case "not_found":
        throw new AppError("pending_action_not_found", 404, "Действие не найдено");
      case "cancelled":
        throw new AppError("pending_action_cancelled", 409, "Действие уже отменено");
      case "expired":
        throw new AppError("pending_action_expired", 409, "Срок действия подтверждения истёк");
      case "incomplete":
        throw new AppError("pending_action_incomplete", 400, outcome.message);
      case "invalid_project":
        throw new AppError(
          "invalid_project",
          400,
          "Выбранный проект не найден или перенесён в архив",
        );
      case "invalid_task":
        throw new AppError(
          "task_not_active",
          400,
          "Выбранная задача не найдена, завершена или перенесена в архив",
        );
      case "reminder_in_past":
        throw new AppError(
          "reminder_in_past",
          400,
          "Время напоминания должно быть в будущем",
        );
      case "unsupported_action":
        throw new AppError(
          "unsupported_action_type",
          400,
          `Тип действия ${outcome.actionType} не поддерживается`,
        );
    }
  },
};
