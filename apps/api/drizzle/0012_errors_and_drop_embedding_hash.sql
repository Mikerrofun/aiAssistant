CREATE TABLE IF NOT EXISTS "public"."errors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"stage" text,
	"code" text NOT NULL,
	"message" text NOT NULL,
	"severity" text DEFAULT 'error' NOT NULL,
	"run_id" uuid,
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "public"."errors" ADD CONSTRAINT "errors_run_id_assistant_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."assistant_runs"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "errors_created_at_idx" ON "public"."errors" USING btree ("created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "errors_source_code_idx" ON "public"."errors" USING btree ("source","code","created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "errors_run_id_idx" ON "public"."errors" USING btree ("run_id") WHERE ("run_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "public"."tasks" DROP COLUMN IF EXISTS "embedding_content_hash";
