import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { assistantRuns } from "./assistant";
import { users } from "./users";

export const projectPriorityEnum = pgEnum("project_priority", ["P1", "P2", "P3"]);
export const projectLifecycleEnum = pgEnum("project_lifecycle", [
  "PERMANENT",
  "TEMPORARY",
  "PLANNED",
  "SUPPORTING",
  "EXPLORATORY",
]);
export const projectNoteTypeEnum = pgEnum("project_note_type", [
  "NOTE",
  "DECISION",
  "AGREEMENT",
  "MATERIAL",
  "CONTEXT",
]);
export const agreementStatusEnum = pgEnum("agreement_status", [
  "TENTATIVE",
  "CONFIRMED",
  "REVISED",
  "CANCELLED",
]);
export const taskPriorityEnum = pgEnum("task_priority", ["NORMAL", "URGENT"]);
export const taskStatusEnum = pgEnum("task_status", ["IN_PROGRESS", "COMPLETED", "CANCELLED"]);
export const reminderKindEnum = pgEnum("reminder_kind", [
  "DAY_BEFORE",
  "ON_DUE_DATE",
  "CUSTOM",
  "OVERDUE_3_DAYS",
]);
export const reminderStatusEnum = pgEnum("reminder_status", ["PENDING", "SENT", "CANCELLED"]);

export type ProjectNoteContour =
  | "PUBLIC_COMMITTEE"
  | "COMMERCIAL_STRATECO"
  | "EXTRACT_BUSINESS"
  | "PERSONAL_FEES";

export type ProjectNoteMetadata = {
  participants?: string[];
  meetingDate?: string;
  legalStatus?: string;
  paymentModel?: string;
  contour?: ProjectNoteContour;
  links?: string[];
};

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => projects.id, {
      onDelete: "restrict",
    }),
    slug: text("slug"),
    name: text("name").notNull(),
    description: text("description"),
    profile: text("profile"),
    roleSummary: text("role_summary"),
    rules: text("rules"),
    priority: projectPriorityEnum("priority").notNull().default("P2"),
    lifecycle: projectLifecycleEnum("lifecycle").notNull().default("PERMANENT"),
    isActive: boolean("is_active").notNull().default(true),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("projects_active_idx").on(table.isActive),
    index("projects_name_idx").on(table.name),
    index("projects_user_id_idx").on(table.userId),
    index("projects_parent_id_idx").on(table.parentId),
    index("projects_priority_active_idx").on(table.isActive, table.priority, table.parentId),
    uniqueIndex("projects_slug_unique_idx")
      .on(table.slug)
      .where(sql`${table.slug} IS NOT NULL`),
    check("projects_parent_not_self_check", sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`),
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
    owner: text("owner"),
    assignee: text("assignee"),
    nextStep: text("next_step"),
    dueDate: date("due_date"),
    dueTime: time("due_time"),
    dateApproximate: boolean("date_approximate").notNull().default(false),
    priority: taskPriorityEnum("priority").notNull().default("NORMAL"),
    status: taskStatusEnum("status").notNull().default("IN_PROGRESS"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    // pgvector HNSW caps at 2000 dims for `vector` (4000 for `halfvec`); exact cosine scan
    // is used at 4096 dims, so only a partial B-tree index tracks missing active vectors.
    embedding: vector("embedding", { dimensions: 4096 }),
    embeddingModel: text("embedding_model"),
    embeddingContentHash: text("embedding_content_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("tasks_due_date_idx").on(table.dueDate, table.dueTime),
    index("tasks_project_status_idx").on(table.projectId, table.status, table.isActive),
    index("tasks_missing_embedding_idx")
      .on(table.id)
      .where(
        sql`${table.status} = 'IN_PROGRESS' AND ${table.isActive} = true AND ${table.embedding} IS NULL`,
      ),
    index("tasks_assignee_idx")
      .on(table.assignee)
      .where(sql`${table.assignee} IS NOT NULL AND ${table.isActive} = true`),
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
    isApproximate: boolean("is_approximate").notNull().default(false),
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
    agreementStatus: agreementStatusEnum("agreement_status"),
    supersededById: uuid("superseded_by_id").references((): AnyPgColumn => projectNotes.id, {
      onDelete: "set null",
    }),
    isActive: boolean("is_active").notNull().default(true),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<ProjectNoteMetadata | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("project_notes_project_idx").on(table.projectId, table.createdAt),
    index("project_notes_active_idx").on(table.projectId, table.isActive, table.createdAt.desc()),
    index("project_notes_type_status_idx")
      .on(table.projectId, table.type, table.agreementStatus)
      .where(sql`${table.isActive} = true`),
    index("project_notes_superseded_by_idx")
      .on(table.supersededById)
      .where(sql`${table.supersededById} IS NOT NULL`),
    index("project_notes_search_fts_idx").using(
      "gin",
      sql`to_tsvector('russian', coalesce(${table.title}, '') || ' ' || coalesce(${table.content}, ''))`,
    ),
    index("project_notes_title_trgm_idx").using("gin", sql`${table.title} gin_trgm_ops`),
    index("project_notes_content_trgm_idx").using("gin", sql`${table.content} gin_trgm_ops`),
    check(
      "project_notes_agreement_status_check",
      sql`${table.type} = 'AGREEMENT' OR ${table.agreementStatus} IS NULL`,
    ),
    check(
      "project_notes_superseded_not_self_check",
      sql`${table.supersededById} IS NULL OR ${table.supersededById} <> ${table.id}`,
    ),
  ],
);

export type ProjectRow = typeof projects.$inferSelect;
export type TaskRow = typeof tasks.$inferSelect;
export type ReminderRow = typeof reminders.$inferSelect;
export type ProjectNoteRow = typeof projectNotes.$inferSelect;
