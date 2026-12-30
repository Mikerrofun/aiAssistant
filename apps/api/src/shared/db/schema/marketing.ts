
import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const marketingSourceTypeEnum = pgEnum(
  "marketing_source_type",
  [
    "TELEGRAM_CHANNEL",
    "WEBSITE",
    "REFERENCE_POST",
    "MANUAL",
  ],
);

export const contentIdeaStatusEnum = pgEnum(
  "content_idea_status",
  [
    "PENDING",
    "APPROVED",
  ],
);

export const publicationStatusEnum = pgEnum(
  "publication_status",
  [
    "DRAFT",
    "PENDING_REVIEW",
    "APPROVED",
    "ARCHIVED",
  ],
);

export const publicationAssetTypeEnum = pgEnum(
  "publication_asset_type",
  [
    "IMAGE",
  ],
);

export const marketingSources = pgTable(
  "marketing_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    name: text("name").notNull(),

    sourceType: marketingSourceTypeEnum("source_type")
      .notNull(),

    url: text("url").notNull().unique(),

    isActive: boolean("is_active")
      .notNull()
      .default(true),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    index("marketing_sources_active_idx").on(
      table.isActive,
      table.sourceType,
    ),
  ],
);

export const sourceMaterials = pgTable(
  "source_materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    sourceId: uuid("source_id").references(
      () => marketingSources.id,
      {
        onDelete: "set null",
      },
    ),

    title: text("title"),

    url: text("url").notNull(),

    content: text("content"),

    publishedAt: timestamp("published_at", {
      withTimezone: true,
    }),

    collectedAt: timestamp("collected_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    index("source_materials_source_idx").on(
      table.sourceId,
      table.collectedAt,
    ),
  ],
);

export const contentIdeas = pgTable(
  "content_ideas",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    materialId: uuid("material_id").references(
      () => sourceMaterials.id,
      {
        onDelete: "set null",
      },
    ),

    title: text("title").notNull(),

    description: text("description"),

    status: contentIdeaStatusEnum("status")
      .notNull()
      .default("PENDING"),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    approvedAt: timestamp("approved_at", {
      withTimezone: true,
    }),
  },
  (table) => [
    index("content_ideas_status_idx").on(
      table.status,
      table.createdAt,
    ),
  ],
);

export const publications = pgTable(
  "publications",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    ideaId: uuid("idea_id").references(
      () => contentIdeas.id,
      {
        onDelete: "set null",
      },
    ),

    title: text("title"),

    body: text("body").notNull(),

    status: publicationStatusEnum("status")
      .notNull()
      .default("DRAFT"),

    revision: integer("revision").notNull().default(1),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    approvedAt: timestamp("approved_at", {
      withTimezone: true,
    }),
  },
  (table) => [
    index("publications_status_idx").on(
      table.status,
      table.createdAt,
    ),
  ],
);

export const publicationAssets = pgTable(
  "publication_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    publicationId: uuid("publication_id")
      .notNull()
      .references(
        () => publications.id,
        {
          onDelete: "cascade",
        },
      ),

    assetType: publicationAssetTypeEnum("asset_type")
      .notNull()
      .default("IMAGE"),

    storagePath: text("storage_path"),

    publicUrl: text("public_url"),

    generationPrompt: text("generation_prompt"),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    index("publication_assets_publication_idx").on(
      table.publicationId,
    ),
  ],
);

export type MarketingSourceRow =
  typeof marketingSources.$inferSelect;

export type SourceMaterialRow =
  typeof sourceMaterials.$inferSelect;

export type ContentIdeaRow =
  typeof contentIdeas.$inferSelect;

export type PublicationRow =
  typeof publications.$inferSelect;
