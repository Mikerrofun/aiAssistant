CREATE TYPE "public"."assistant_context_status" AS ENUM('IN_CONTEXT', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."assistant_run_status" AS ENUM('PROCESSING', 'DONE', 'FAILED');--> statement-breakpoint
CREATE TABLE "assistant_context" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assistant_id" uuid NOT NULL,
	"run_id" uuid,
	"text" text NOT NULL,
	"status" "assistant_context_status" DEFAULT 'IN_CONTEXT' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assistant_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assistant_id" uuid NOT NULL,
	"prompt_version" text,
	"status" "assistant_run_status" DEFAULT 'PROCESSING' NOT NULL,
	"text_before" text,
	"text_after" text,
	"llm_diff" jsonb,
	"content_hash" text,
	"error" text,
	"pipeline_stats" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assistants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"prompt_version" text DEFAULT '1' NOT NULL,
	"tools" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistants_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "prompts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"text" text NOT NULL,
	"file_version" text DEFAULT '1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prompts_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "assistant_context" ADD CONSTRAINT "assistant_context_assistant_id_assistants_id_fk" FOREIGN KEY ("assistant_id") REFERENCES "public"."assistants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_context" ADD CONSTRAINT "assistant_context_run_id_assistant_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."assistant_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_runs" ADD CONSTRAINT "assistant_runs_assistant_id_assistants_id_fk" FOREIGN KEY ("assistant_id") REFERENCES "public"."assistants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_context_window_idx" ON "assistant_context" USING btree ("assistant_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_context_run_unique_idx" ON "assistant_context" USING btree ("run_id") WHERE "assistant_context"."run_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "assistant_runs_assistant_created_idx" ON "assistant_runs" USING btree ("assistant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "assistant_runs_content_hash_idx" ON "assistant_runs" USING btree ("content_hash");