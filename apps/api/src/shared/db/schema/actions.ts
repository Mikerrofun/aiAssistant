
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import {
  assistantRuns,
  assistants,
} from "./assistant";

export const pendingActionStatusEnum = pgEnum(
  "pending_action_status",
  [
    "NEEDS_CLARIFICATION",
    "PENDING",
    "APPLIED",
    "CANCELLED",
    "EXPIRED",
  ],
);

export const pendingActions = pgTable(
  "pending_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    assistantId: uuid("assistant_id")
      .notNull()
      .references(() => assistants.id, {
        onDelete: "restrict",
      }),

    runId: uuid("run_id").references(
      () => assistantRuns.id,
      {
        onDelete: "set null",
      },
    ),

    actionType: text("action_type").notNull(),

    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull(),

    candidates: jsonb("candidates")
      .$type<unknown[]>()
      .notNull()
      .default([]),

    clarificationQuestion: text("clarification_question"),

    resultEntityId: uuid("result_entity_id"),

    status: pendingActionStatusEnum("status")
      .notNull()
      .default("PENDING"),

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    resolvedAt: timestamp("resolved_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    index("pending_actions_assistant_status_created_idx").on(
  table.assistantId,
  table.status,
  table.createdAt.desc(),
),

    index("pending_actions_expires_at_idx").on(
      table.expiresAt,
    ),
  ],
);

export type PendingActionRow =
  typeof pendingActions.$inferSelect;

export type NewPendingActionRow =
  typeof pendingActions.$inferInsert;
