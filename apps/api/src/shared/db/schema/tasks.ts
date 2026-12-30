import {
  boolean,
  date,
  index,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { projects } from "./projects";

export const taskPriorityEnum = pgEnum("task_priority", [
  "NORMAL",
  "URGENT",
]);

export const taskStatusEnum = pgEnum("task_status", [
  "ACCEPTED",
  "COMPLETED",
  "CANCELLED",
]);

export const reminderStatusEnum = pgEnum("reminder_status", [
  "PENDING",
  "SENT",
  "CANCELLED",
]);

export const reminderKindEnum = pgEnum("reminder_kind", [
  "CUSTOM",
  "DUE",
  "OVERDUE_3_DAYS",
]);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, {
        onDelete: "restrict",
      }),

    title: text("title").notNull(),
    description: text("description"),

    dueDate: date("due_date", {
      mode: "string",
    }),

    dueTime: time("due_time"),

    priority: taskPriorityEnum("priority")
      .notNull()
      .default("NORMAL"),

    status: taskStatusEnum("status")
  .notNull()
  .default("ACCEPTED"),

    completedAt: timestamp("completed_at", {
      withTimezone: true,
    }),

    isActive: boolean("is_active").notNull().default(true),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    index("tasks_project_status_idx").on(
      table.projectId,
      table.status,
      table.isActive,
    ),

    index("tasks_due_date_idx").on(
      table.dueDate,
      table.dueTime,
    ),
  ],
);

export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, {
        onDelete: "cascade",
      }),

    kind: reminderKindEnum("kind")
      .notNull()
      .default("CUSTOM"),

    remindAt: timestamp("remind_at", {
      withTimezone: true,
    }).notNull(),

    status: reminderStatusEnum("status")
      .notNull()
      .default("PENDING"),

    sentAt: timestamp("sent_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    index("reminders_status_date_idx").on(
      table.status,
      table.remindAt,
    ),

    index("reminders_task_idx").on(table.taskId),
  ],
);

export type TaskRow = typeof tasks.$inferSelect;
export type NewTaskRow = typeof tasks.$inferInsert;

export type ReminderRow = typeof reminders.$inferSelect;