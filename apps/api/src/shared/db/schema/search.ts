import {
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { projects } from "./projects";

export const searchEmbeddingEntityTypeEnum = pgEnum("search_embedding_entity_type", [
  "PROJECT",
  "TASK",
  "PROJECT_NOTE",
  "CONTENT_IDEA",
]);

export const searchEmbeddings = pgTable(
  "search_embeddings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityType: searchEmbeddingEntityTypeEnum("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull().default(0),
    content: text("content").notNull(),
    contentHash: text("content_hash").notNull(),
    embedding: vector("embedding", { dimensions: 1536 }),
    embeddingModel: text("embedding_model").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("search_embeddings_entity_chunk_unique_idx").on(
      table.entityType,
      table.entityId,
      table.chunkIndex,
    ),
    index("search_embeddings_project_entity_idx").on(table.projectId, table.entityType),
    index("search_embeddings_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
  ],
);

export type SearchEmbeddingRow = typeof searchEmbeddings.$inferSelect;
