import type { AssistantRunSource, AssistantRunStage } from "@/entities/assistant-run/model/types";
import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const assistantRunStatusEnum = pgEnum("assistant_run_status", ["PROCESSING", "DONE", "FAILED"]);
export const assistantContextStatusEnum = pgEnum("assistant_context_status", ["IN_CONTEXT", "ARCHIVED"]);
export const assistantContextRoleEnum = pgEnum("assistant_context_role", ["USER", "ASSISTANT"]);
export const pendingActionStatusEnum = pgEnum("pending_action_status", [
  "NEEDS_CLARIFICATION",
  "PENDING",
  "APPLIED",
  "CANCELLED",
  "EXPIRED",
]);

export type AssistantTool = { name: string; description: string };

export const assistants = pgTable(
  "assistants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull().unique(),
    name: text("name").notNull(),
    promptVersion: text("prompt_version").notNull().default("1"),
    tools: jsonb("tools").$type<AssistantTool[]>().notNull().default([]),
    // 0 means dialog memory is disabled (no context entries are included in agent requests).
    contextTtlMinutes: integer("context_ttl_minutes").notNull().default(180),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("assistants_context_ttl_minutes_check", sql`${table.contextTtlMinutes} >= 0`),
  ],
);

export const assistantRuns = pgTable(
  "assistant_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assistantId: uuid("assistant_id")
      .notNull()
      .references(() => assistants.id, { onDelete: "restrict" }),
    source: text("source").$type<AssistantRunSource | null>(),
    stage: text("stage").$type<AssistantRunStage | null>(),
    promptVersion: text("prompt_version"),
    status: assistantRunStatusEnum("status").notNull().default("PROCESSING"),
    textBefore: text("text_before"),
    textAfter: text("text_after"),
    llmDiff: jsonb("llm_diff").$type<{ input: string; replace: string }[] | null>(),
    contentHash: text("content_hash"),
    error: text("error"),
    pipelineStats: jsonb("pipeline_stats").$type<PipelineStats | null>(),
    costs: jsonb("costs").$type<AssistantCostBreakdown>().notNull().default(sql`'{}'::jsonb`),
    billedCostUsd: numeric("billed_cost_usd", { precision: 12, scale: 6 }).notNull().default("0.000000"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("assistant_runs_assistant_created_idx").on(table.assistantId, table.createdAt.desc()),
    index("assistant_runs_content_hash_idx").on(table.contentHash),
  ],
);

export const pendingActions = pgTable(
  "pending_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assistantId: uuid("assistant_id")
      .notNull()
      .references(() => assistants.id, { onDelete: "restrict" }),
    runId: uuid("run_id").references(() => assistantRuns.id, { onDelete: "set null" }),
    actionType: text("action_type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: pendingActionStatusEnum("status").notNull().default("PENDING"),
    candidates: jsonb("candidates").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    clarificationQuestion: text("clarification_question"),
    resultEntityId: uuid("result_entity_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("pending_actions_assistant_status_created_idx").on(
      table.assistantId,
      table.status,
      table.createdAt.desc(),
    ),
    index("pending_actions_expires_at_idx").on(table.expiresAt),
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
    role: assistantContextRoleEnum("role").notNull().default("USER"),
    pendingActionId: uuid("pending_action_id").references(() => pendingActions.id, {
      onDelete: "set null",
    }),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    text: text("text").notNull(),
    status: assistantContextStatusEnum("status").notNull().default("IN_CONTEXT"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("assistant_context_window_idx").on(table.assistantId, table.status, table.createdAt.desc()),
    index("assistant_context_pending_action_idx").on(table.pendingActionId),
    uniqueIndex("assistant_context_run_unique_idx")
      .on(table.runId, table.role)
      .where(sql`${table.runId} IS NOT NULL`),
  ],
);

export type AssistantRow = typeof assistants.$inferSelect;
export type AssistantRunRow = typeof assistantRuns.$inferSelect;
export type PendingActionRow = typeof pendingActions.$inferSelect;
export type AssistantContextRow = typeof assistantContext.$inferSelect;
