import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { assistantRuns } from "./assistant";

export type ErrorSeverity = "warn" | "error";

export const errors = pgTable(
  "errors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(),
    stage: text("stage"),
    code: text("code").notNull(),
    message: text("message").notNull(),
    severity: text("severity").$type<ErrorSeverity>().notNull().default("error"),
    runId: uuid("run_id").references(() => assistantRuns.id, { onDelete: "set null" }),
    details: jsonb("details").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("errors_created_at_idx").on(table.createdAt.desc()),
    index("errors_source_code_idx").on(table.source, table.code, table.createdAt.desc()),
    index("errors_run_id_idx")
      .on(table.runId)
      .where(sql`${table.runId} IS NOT NULL`),
  ],
);

export type ErrorRow = typeof errors.$inferSelect;
export type NewErrorRow = typeof errors.$inferInsert;
