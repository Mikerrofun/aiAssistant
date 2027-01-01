ALTER TABLE "public"."tasks" ADD COLUMN IF NOT EXISTS "embedding" vector(4096);--> statement-breakpoint
ALTER TABLE "public"."tasks" ADD COLUMN IF NOT EXISTS "embedding_model" text;--> statement-breakpoint
ALTER TABLE "public"."tasks" ADD COLUMN IF NOT EXISTS "embedding_content_hash" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tasks_missing_embedding_idx" ON "public"."tasks" USING btree ("id") WHERE ("status" = 'IN_PROGRESS' AND "is_active" = true AND "embedding" IS NULL);
