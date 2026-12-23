import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import { sql } from "drizzle-orm";
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const assistantRunStatusEnum = pgEnum("assistant_run_status", ["PROCESSING", "DONE", "FAILED"]);
export const assistantRunSourceEnum = pgEnum("assistant_run_source", ["voice", "text"]);
export const assistantRunStageEnum = pgEnum("assistant_run_stage", ["created", "stt", "validation", "done", "failed"]);
export const assistantContextStatusEnum = pgEnum("assistant_context_status", ["IN_CONTEXT", "ARCHIVED"]);

export type AssistantTool = { name: string; description: string };

export const assistants = pgTable("assistants", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  promptVersion: text("prompt_version").notNull().default("1"),
  tools: jsonb("tools").$type<AssistantTool[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const assistantRuns = pgTable(
  "assistant_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assistantId: uuid("assistant_id")
      .notNull()
      .references(() => assistants.id, { onDelete: "restrict" }),
    source: assistantRunSourceEnum("source").notNull(),
    stage: assistantRunStageEnum("stage").notNull().default("created"),
    promptVersion: text("prompt_version"),
    status: assistantRunStatusEnum("status").notNull().default("PROCESSING"),
    textBefore: text("text_before"),
    textAfter: text("text_after"),
    llmDiff: jsonb("llm_diff").$type<{ input: string; replace: string }[] | null>(),
    contentHash: text("content_hash"),
    error: text("error"),
    pipelineStats: jsonb("pipeline_stats").$type<Record<string, unknown> | null>(),
    costs: jsonb("costs").$type<AssistantCostBreakdown | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("assistant_runs_assistant_created_idx").on(table.assistantId, table.createdAt.desc()),
    index("assistant_runs_content_hash_idx").on(table.contentHash),
  ],
);

export const assistantContext = pgTable(
  "assistant_context",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assistantId: uuid("assistant_id")
      .notNull()
      .references(() => assistants.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => assistantRuns.id, { onDelete: "set null" }),
    text: text("text").notNull(),
    status: assistantContextStatusEnum("status").notNull().default("IN_CONTEXT"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("assistant_context_window_idx").on(table.assistantId, table.status, table.createdAt.desc()),
    uniqueIndex("assistant_context_run_unique_idx")
      .on(table.runId)
      .where(sql`${table.runId} IS NOT NULL`),
  ],
);

export type AssistantRow = typeof assistants.$inferSelect;
export type AssistantRunRow = typeof assistantRuns.$inferSelect;
export type AssistantContextRow = typeof assistantContext.$inferSelect;
