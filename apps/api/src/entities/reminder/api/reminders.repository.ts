import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/entities/assistant-context/api/assistant-context.repository";
import { normalizeDbTime } from "@/entities/task/api/tasks.repository";
import { getDb } from "@/shared/db/client";
import { projects, reminders, tasks } from "@/shared/db/schema";
import { AppError } from "@/shared/lib/errors";
import { computeRemindAt } from "../lib/compute-remind-at";
import { AUTO_RECALC_REMINDER_KINDS, DEFAULT_REMINDER_TIMEZONE } from "../model/config";
import type {
  CreateReminderInput,
  ListRemindersFilter,
  ReminderDraft,
  ReminderKind,
  ReminderRecord,
  ReminderWithTaskRecord,
  UpdateReminderInput,
} from "../model/types";

function mapReminderRow(row: typeof reminders.$inferSelect): ReminderRecord {
  return {
    id: row.id,
    taskId: row.taskId,
    kind: row.kind,
    remindAt: row.remindAt,
    isApproximate: row.isApproximate,
    status: row.status,
    sentAt: row.sentAt,
    createdAt: row.createdAt,
  };
}

export const remindersRepository = {
  async findById(id: string, executor: DbExecutor = getDb()): Promise<ReminderRecord | null> {
    const [row] = await executor
      .select()
      .from(reminders)
      .where(eq(reminders.id, id))
      .limit(1);
    return row ? mapReminderRow(row) : null;
  },

  async listByTaskId(
    taskId: string,
    executor: DbExecutor = getDb(),
  ): Promise<ReminderRecord[]> {
    const rows = await executor
      .select()
      .from(reminders)
      .where(eq(reminders.taskId, taskId))
      .orderBy(asc(reminders.remindAt), asc(reminders.createdAt));
    return rows.map(mapReminderRow);
  },

  async listPendingByTaskIds(
    taskIds: readonly string[],
    executor: DbExecutor = getDb(),
  ): Promise<Map<string, ReminderRecord[]>> {
    const grouped = new Map<string, ReminderRecord[]>();
    if (taskIds.length === 0) return grouped;

    const rows = await executor
      .select()
      .from(reminders)
      .where(and(inArray(reminders.taskId, [...taskIds]), eq(reminders.status, "PENDING")))
      .orderBy(asc(reminders.remindAt), asc(reminders.createdAt));

    for (const row of rows) {
      const mapped = mapReminderRow(row);
      const bucket = grouped.get(mapped.taskId);
      if (bucket) {
        bucket.push(mapped);
      } else {
        grouped.set(mapped.taskId, [mapped]);
      }
    }
    return grouped;
  },

  async listWithTaskDetails(
    filter?: ListRemindersFilter,
    executor: DbExecutor = getDb(),
  ): Promise<ReminderWithTaskRecord[]> {
    const parent = alias(projects, "parent_project");
    const status = filter?.status ?? (filter?.taskId ? undefined : "PENDING");

    const conditions = [
      eq(tasks.isActive, true),
      // Always exclude reminders whose task belongs to an archived project or has an archived parent.
      eq(projects.isActive, true),
      isNull(projects.archivedAt),
      or(
        isNull(projects.parentId),
        and(eq(parent.isActive, true), isNull(parent.archivedAt)),
      )!,
    ];

    if (filter?.taskId) {
      conditions.push(eq(reminders.taskId, filter.taskId));
    }
    if (status) {
      conditions.push(eq(reminders.status, status));
    }

    const rows = await executor
      .select({
        reminder: reminders,
        taskTitle: tasks.title,
        taskDueDate: tasks.dueDate,
        taskDueTime: tasks.dueTime,
        taskStatus: tasks.status,
        projectId: projects.id,
        projectName: projects.name,
        parentProjectId: parent.id,
        parentProjectName: parent.name,
      })
      .from(reminders)
      .innerJoin(tasks, eq(tasks.id, reminders.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(parent, eq(parent.id, projects.parentId))
      .where(and(...conditions))
      .orderBy(asc(reminders.remindAt), asc(reminders.createdAt));

    return rows.map((row) => ({
      ...mapReminderRow(row.reminder),
      taskTitle: row.taskTitle,
      taskDueDate: row.taskDueDate,
      taskDueTime: normalizeDbTime(row.taskDueTime),
      taskStatus: row.taskStatus,
      projectId: row.projectId,
      projectName: row.projectName,
      parentProjectId: row.parentProjectId ?? null,
      parentProjectName: row.parentProjectName ?? null,
    }));
  },

  async create(executor: DbExecutor, input: CreateReminderInput): Promise<ReminderRecord> {
    const [created] = await executor
      .insert(reminders)
      .values({
        taskId: input.taskId,
        kind: input.kind,
        remindAt: input.remindAt,
        isApproximate: input.isApproximate === true,
        status: input.status ?? "PENDING",
      })
      .returning();

    return mapReminderRow(created);
  },

  async update(
    executor: DbExecutor,
    id: string,
    patch: UpdateReminderInput,
  ): Promise<ReminderRecord> {
    const existing = await this.findById(id, executor);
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

    const updates: Partial<typeof reminders.$inferInsert> = {};
    if (patch.kind !== undefined) updates.kind = patch.kind;
    if (patch.remindAt !== undefined) updates.remindAt = patch.remindAt;
    if (patch.isApproximate !== undefined) updates.isApproximate = patch.isApproximate;

    const [updated] = await executor
      .update(reminders)
      .set(updates)
      .where(and(eq(reminders.id, id), eq(reminders.status, "PENDING")))
      .returning();

    if (!updated) {
      throw new AppError(
        "reminder_not_editable",
        409,
        "Редактировать можно только активное напоминание",
      );
    }
    return mapReminderRow(updated);
  },

  async cancelById(executor: DbExecutor, id: string): Promise<ReminderRecord> {
    const existing = await this.findById(id, executor);
    if (!existing) {
      throw new AppError("reminder_not_found", 404, "Напоминание не найдено");
    }
    if (existing.status === "CANCELLED") {
      return existing;
    }
    if (existing.status === "SENT") {
      throw new AppError(
        "reminder_already_sent",
        409,
        "Отправленное напоминание нельзя отменить",
      );
    }

    const [updated] = await executor
      .update(reminders)
      .set({ status: "CANCELLED" })
      .where(and(eq(reminders.id, id), eq(reminders.status, "PENDING")))
      .returning();

    if (!updated) {
      const fresh = await this.findById(id, executor);
      if (fresh?.status === "CANCELLED") return fresh;
      throw new AppError(
        "reminder_already_sent",
        409,
        "Отправленное напоминание нельзя отменить",
      );
    }
    return mapReminderRow(updated);
  },

  async cancelPendingByTaskId(
    executor: DbExecutor,
    taskId: string,
    kinds?: readonly ReminderKind[],
  ): Promise<number> {
    const conditions = [eq(reminders.taskId, taskId), eq(reminders.status, "PENDING")];
    if (kinds && kinds.length > 0) {
      conditions.push(inArray(reminders.kind, [...kinds]));
    }

    const updated = await executor
      .update(reminders)
      .set({ status: "CANCELLED" })
      .where(and(...conditions))
      .returning({ id: reminders.id });

    return updated.length;
  },

  async applyDraftForNewTask(
    executor: DbExecutor,
    input: {
      taskId: string;
      draft: ReminderDraft | null | undefined;
      dueDate: string | null | undefined;
      dueTime: string | null | undefined;
      now?: Date;
      timezone?: string;
    },
  ): Promise<ReminderRecord | null> {
    const computed = computeRemindAt({
      draft: input.draft,
      dueDate: input.dueDate,
      dueTime: input.dueTime,
      now: input.now,
      timezone: input.timezone ?? DEFAULT_REMINDER_TIMEZONE,
    });
    if (!computed) return null;

    return this.create(executor, {
      taskId: input.taskId,
      kind: computed.kind,
      remindAt: computed.remindAt,
      isApproximate: computed.isApproximate,
      status: "PENDING",
    });
  },

  /**
   * Recalculates only automatic due-relative reminders (DAY_BEFORE, ON_DUE_DATE)
   * when a task's dueDate or dueTime changes. CUSTOM and OVERDUE_3_DAYS stay untouched.
   */
  async syncAutoRemindersForTask(
    executor: DbExecutor,
    input: {
      taskId: string;
      dueDate: string | null;
      dueTime: string | null;
      now?: Date;
      timezone?: string;
    },
  ): Promise<ReminderRecord[]> {
    const existing = await executor
      .select()
      .from(reminders)
      .where(
        and(
          eq(reminders.taskId, input.taskId),
          eq(reminders.status, "PENDING"),
          inArray(reminders.kind, [...AUTO_RECALC_REMINDER_KINDS]),
        ),
      )
      .orderBy(asc(reminders.remindAt));

    if (existing.length === 0) return [];

    const now = input.now ?? new Date();
    const timezone = input.timezone ?? DEFAULT_REMINDER_TIMEZONE;
    const created: ReminderRecord[] = [];

    await executor
      .update(reminders)
      .set({ status: "CANCELLED" })
      .where(
        and(
          eq(reminders.taskId, input.taskId),
          eq(reminders.status, "PENDING"),
          inArray(reminders.kind, [...AUTO_RECALC_REMINDER_KINDS]),
        ),
      );

    for (const row of existing) {
      const computed = computeRemindAt({
        draft: {
          kind: row.kind as "DAY_BEFORE" | "ON_DUE_DATE",
          isApproximate: row.isApproximate,
        },
        dueDate: input.dueDate,
        dueTime: input.dueTime,
        now,
        timezone,
      });
      if (!computed) continue;

      const next = await this.create(executor, {
        taskId: input.taskId,
        kind: computed.kind,
        remindAt: computed.remindAt,
        isApproximate: computed.isApproximate,
        status: "PENDING",
      });
      created.push(next);
    }

    return created;
  },
};
