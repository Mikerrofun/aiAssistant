import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const prompts = pgTable("prompts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  text: text("text").notNull(),
  contentHash: text("content_hash").notNull(),
  fileVersion: text("file_version").notNull().default("1"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PromptRow = typeof prompts.$inferSelect;
