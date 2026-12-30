import { and, desc, eq, gt, inArray, lte } from "drizzle-orm";
import type { DbExecutor } from "@/entities/assistant-context/api/assistant-context.repository";
import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import { normalizeReminderDraft } from "@/entities/reminder/lib/compute-remind-at";
import type { ReminderRecord } from "@/entities/reminder/model/types";
import { normalizeDbTime, tasksRepository } from "@/entities/task/api/tasks.repository";
import type { TaskRecord } from "@/entities/task/model/types";
import { getDb } from "@/shared/db/client";
import { pendingActions, projects, tasks } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import type {
  CreatePendingActionInput,
  PendingActionCandidate,
  PendingActionRecord,
  PendingActionStatus,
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

export type ConfirmedTaskWithReminders = TaskRecord & {
  reminders: ReminderRecord[];
};

export type ConfirmPendingActionResult = {
  pendingAction: PendingActionRecord;
  createdEntity: ConfirmedTaskWithReminders | null;
  alreadyApplied: boolean;
};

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
    const outcome = await getDb().transaction(async (tx) => {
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
        if (locked.resultEntityId) {
          const [taskRow] = await tx
            .select()
            .from(tasks)
            .where(eq(tasks.id, locked.resultEntityId))
            .limit(1);
          if (taskRow) {
            const remindersByTask = await remindersRepository.listPendingByTaskIds([taskRow.id], tx);
            existingTask = {
              ...taskRow,
              dueTime: normalizeDbTime(taskRow.dueTime),
              reminders: remindersByTask.get(taskRow.id) ?? [],
            };
          }
        }
        return {
          kind: "applied" as const,
          pendingAction: mapPendingActionRow(locked),
          createdEntity: existingTask,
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

      if (locked.actionType !== "task.create") {
        return { kind: "unsupported_action" as const, actionType: locked.actionType };
      }

      const payload = asTaskCreatePayload(locked.payload);
      const missingFields: TaskMissingField[] = [];
      if (!payload.title) missingFields.push("title");
      if (!payload.projectId) missingFields.push("projectId");
      if (!payload.dueDate) missingFields.push("dueDate");

      if (locked.status === "NEEDS_CLARIFICATION" || missingFields.length > 0) {
        return { kind: "incomplete" as const, missingFields };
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
        return { kind: "invalid_project" as const };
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
          return { kind: "invalid_project" as const };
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
        .where(eq(pendingActions.id, id))
        .returning();

      return {
        kind: "applied" as const,
        pendingAction: mapPendingActionRow(updatedAction),
        createdEntity: {
          ...createdTask,
          reminders: createdReminder ? [createdReminder] : [],
        },
        alreadyApplied: false,
      };
    });

    switch (outcome.kind) {
      case "applied":
        return {
          pendingAction: outcome.pendingAction,
          createdEntity: outcome.createdEntity,
          alreadyApplied: outcome.alreadyApplied,
        };
      case "not_found":
        throw new AppError("pending_action_not_found", 404, "Действие не найдено");
      case "cancelled":
        throw new AppError("pending_action_cancelled", 409, "Действие уже отменено");
      case "expired":
        throw new AppError("pending_action_expired", 409, "Срок действия подтверждения истёк");
      case "incomplete":
        throw new AppError(
          "pending_action_incomplete",
          400,
          `Заполните обязательные поля: ${outcome.missingFields.join(", ")}`,
        );
      case "invalid_project":
        throw new AppError(
          "invalid_project",
          400,
          "Выбранный проект не найден или перенесён в архив",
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
