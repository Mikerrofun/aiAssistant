
import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  boolean,
} from "drizzle-orm/pg-core";

import { assistantRuns } from "./assistant";
import { users } from "./users";

export const projectNoteTypeEnum = pgEnum("project_note_type", [
  "NOTE",
  "DECISION",
  "AGREEMENT",
  "MATERIAL",
]);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id").references(() => users.id, {
      onDelete: "cascade",
    }),

    name: text("name").notNull(),
    description: text("description"),

    // Дополнительный профиль проекта для контекста ИИ.
    profile: text("profile"),

    isActive: boolean("is_active").notNull().default(true),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    archivedAt: timestamp("archived_at", {
      withTimezone: true,
    }),
  },
  (table) => [
    index("projects_active_idx").on(table.isActive),
    index("projects_name_idx").on(table.name),
    index("projects_user_id_idx").on(table.userId),
  ],
);

export const projectNotes = pgTable(
  "project_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, {
        onDelete: "cascade",
      }),

    runId: uuid("run_id").references(() => assistantRuns.id, {
      onDelete: "set null",
    }),

    title: text("title").notNull(),
    content: text("content").notNull(),

    type: projectNoteTypeEnum("type")
      .notNull()
      .default("NOTE"),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    index("project_notes_project_idx").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);

export type ProjectRow = typeof projects.$inferSelect;
export type NewProjectRow = typeof projects.$inferInsert;

export type ProjectNoteRow = typeof projectNotes.$inferSelect;
export type NewProjectNoteRow = typeof projectNotes.$inferInsert;
