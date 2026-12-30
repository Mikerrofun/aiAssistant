
import {
  boolean,
  integer,
  pgTable,
  time,
  timestamp,
  uuid,
  varchar,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { users } from "./users";

export const userSettings = pgTable(
  "user_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "cascade",
    }),

    timezone: varchar("timezone", {
      length: 64,
    }).notNull().default("Europe/Moscow"),

    dailySummaryTime: time("daily_summary_time")
      .notNull()
      .default("08:00:00"),

    dailySummaryEnabled: boolean("daily_summary_enabled")
      .notNull()
      .default(true),

    notificationsEnabled: boolean("notifications_enabled")
      .notNull()
      .default(true),

    // Время хранения контекста конкретного пользователя.
    contextTtlMinutes: integer("context_ttl_minutes")
      .notNull()
      .default(180),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("user_settings_user_id_unique_idx").on(table.userId),
  ],
);

export type UserSettingsRow = typeof userSettings.$inferSelect;
export type NewUserSettingsRow = typeof userSettings.$inferInsert;
