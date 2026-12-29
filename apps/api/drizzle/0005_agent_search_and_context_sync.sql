CREATE EXTENSION IF NOT EXISTS "vector";--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "pg_trgm";--> statement-breakpoint
CREATE TYPE "public"."assistant_context_role" AS ENUM('USER', 'ASSISTANT');--> statement-breakpoint
ALTER TABLE "public"."assistant_context" ADD COLUMN "role" "public"."assistant_context_role" DEFAULT 'USER' NOT NULL;--> statement-breakpoint
ALTER TABLE "public"."assistant_context" ADD COLUMN "pending_action_id" uuid;--> statement-breakpoint
ALTER TABLE "public"."assistant_context" ADD COLUMN "metadata" jsonb;--> statement-breakpoint
ALTER TABLE "public"."assistant_context" ADD CONSTRAINT "assistant_context_pending_action_id_pending_actions_id_fk" FOREIGN KEY ("pending_action_id") REFERENCES "public"."pending_actions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_context_pending_action_idx" ON "public"."assistant_context" USING btree ("pending_action_id");--> statement-breakpoint
DROP INDEX IF EXISTS "public"."assistant_context_run_unique_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_context_run_unique_idx" ON "public"."assistant_context" USING btree ("run_id","role") WHERE ("run_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "public"."tasks" ADD COLUMN "date_approximate" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TYPE "public"."task_status" RENAME VALUE 'ACCEPTED' TO 'IN_PROGRESS';--> statement-breakpoint
ALTER TABLE "public"."tasks" ALTER COLUMN "status" SET DEFAULT 'IN_PROGRESS';--> statement-breakpoint
ALTER TYPE "public"."project_note_type" ADD VALUE IF NOT EXISTS 'CONTEXT';--> statement-breakpoint
ALTER TABLE "public"."user_settings" DROP COLUMN IF EXISTS "context_ttl_minutes";--> statement-breakpoint
CREATE TYPE "public"."search_embedding_entity_type" AS ENUM('PROJECT', 'TASK', 'PROJECT_NOTE', 'CONTENT_IDEA');--> statement-breakpoint
CREATE TABLE "public"."search_embeddings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" "public"."search_embedding_entity_type" NOT NULL,
	"entity_id" uuid NOT NULL,
	"project_id" uuid,
	"chunk_index" integer DEFAULT 0 NOT NULL,
	"content" text NOT NULL,
	"content_hash" text NOT NULL,
	"embedding" vector(1536),
	"embedding_model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "public"."search_embeddings" ADD CONSTRAINT "search_embeddings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "search_embeddings_entity_chunk_unique_idx" ON "public"."search_embeddings" USING btree ("entity_type","entity_id","chunk_index");--> statement-breakpoint
CREATE INDEX "search_embeddings_project_entity_idx" ON "public"."search_embeddings" USING btree ("project_id","entity_type");--> statement-breakpoint
CREATE INDEX "search_embeddings_embedding_hnsw_idx" ON "public"."search_embeddings" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "tasks_search_fts_idx" ON "public"."tasks" USING gin (to_tsvector('russian', coalesce("title", '') || ' ' || coalesce("description", '')));--> statement-breakpoint
CREATE INDEX "tasks_title_trgm_idx" ON "public"."tasks" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "tasks_description_trgm_idx" ON "public"."tasks" USING gin ("description" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "project_notes_search_fts_idx" ON "public"."project_notes" USING gin (to_tsvector('russian', coalesce("title", '') || ' ' || coalesce("content", '')));--> statement-breakpoint
CREATE INDEX "project_notes_title_trgm_idx" ON "public"."project_notes" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "project_notes_content_trgm_idx" ON "public"."project_notes" USING gin ("content" gin_trgm_ops);
