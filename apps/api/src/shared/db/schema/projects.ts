import { sql } from "drizzle-orm";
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
import { assistantRuns } from "./assistant";
import { users } from "./users";

export const projectNoteTypeEnum = pgEnum("project_note_type", [
  "NOTE",
  "DECISION",
  "AGREEMENT",
  "MATERIAL",
  "CONTEXT",
]);
export const taskPriorityEnum = pgEnum("task_priority", ["NORMAL", "URGENT"]);
export const taskStatusEnum = pgEnum("task_status", ["IN_PROGRESS", "COMPLETED", "CANCELLED"]);
export const reminderKindEnum = pgEnum("reminder_kind", ["CUSTOM", "DUE", "OVERDUE_3_DAYS"]);
export const reminderStatusEnum = pgEnum("reminder_status", ["PENDING", "SENT", "CANCELLED"]);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    profile: text("profile"),
    isActive: boolean("is_active").notNull().default(true),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("projects_active_idx").on(table.isActive),
    index("projects_name_idx").on(table.name),
    index("projects_user_id_idx").on(table.userId),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    description: text("description"),
    dueDate: date("due_date"),
    dueTime: time("due_time"),
    dateApproximate: boolean("date_approximate").notNull().default(false),
    priority: taskPriorityEnum("priority").notNull().default("NORMAL"),
    status: taskStatusEnum("status").notNull().default("IN_PROGRESS"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("tasks_due_date_idx").on(table.dueDate, table.dueTime),
    index("tasks_project_status_idx").on(table.projectId, table.status, table.isActive),
    index("tasks_search_fts_idx").using(
      "gin",
      sql`to_tsvector('russian', coalesce(${table.title}, '') || ' ' || coalesce(${table.description}, ''))`,
    ),
    index("tasks_title_trgm_idx").using("gin", sql`${table.title} gin_trgm_ops`),
    index("tasks_description_trgm_idx").using("gin", sql`${table.description} gin_trgm_ops`),
  ],
);

export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    kind: reminderKindEnum("kind").notNull().default("CUSTOM"),
    remindAt: timestamp("remind_at", { withTimezone: true }).notNull(),
    status: reminderStatusEnum("status").notNull().default("PENDING"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("reminders_status_date_idx").on(table.status, table.remindAt),
    index("reminders_task_idx").on(table.taskId),
  ],
);

export const projectNotes = pgTable(
  "project_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => assistantRuns.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    content: text("content").notNull(),
    type: projectNoteTypeEnum("type").notNull().default("NOTE"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("project_notes_project_idx").on(table.projectId, table.createdAt),
    index("project_notes_search_fts_idx").using(
      "gin",
      sql`to_tsvector('russian', coalesce(${table.title}, '') || ' ' || coalesce(${table.content}, ''))`,
    ),
    index("project_notes_title_trgm_idx").using("gin", sql`${table.title} gin_trgm_ops`),
    index("project_notes_content_trgm_idx").using("gin", sql`${table.content} gin_trgm_ops`),
  ],
);

export type ProjectRow = typeof projects.$inferSelect;
export type TaskRow = typeof tasks.$inferSelect;
export type ReminderRow = typeof reminders.$inferSelect;
export type ProjectNoteRow = typeof projectNotes.$inferSelect;
