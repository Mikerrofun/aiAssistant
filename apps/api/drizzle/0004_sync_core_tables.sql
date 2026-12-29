CREATE TYPE "public"."content_idea_status" AS ENUM('PENDING', 'APPROVED');--> statement-breakpoint
CREATE TYPE "public"."marketing_source_type" AS ENUM('TELEGRAM_CHANNEL', 'WEBSITE', 'REFERENCE_POST');--> statement-breakpoint
CREATE TYPE "public"."pending_action_status" AS ENUM('NEEDS_CLARIFICATION', 'PENDING', 'APPLIED', 'CANCELLED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."project_note_type" AS ENUM('NOTE', 'DECISION', 'AGREEMENT', 'MATERIAL');--> statement-breakpoint
CREATE TYPE "public"."publication_asset_type" AS ENUM('IMAGE');--> statement-breakpoint
CREATE TYPE "public"."publication_status" AS ENUM('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."reminder_kind" AS ENUM('CUSTOM', 'DUE', 'OVERDUE_3_DAYS');--> statement-breakpoint
CREATE TYPE "public"."reminder_status" AS ENUM('PENDING', 'SENT', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."task_priority" AS ENUM('NORMAL', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('ACCEPTED', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text,
	"display_name" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."user_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"timezone" varchar(64) DEFAULT 'Europe/Moscow' NOT NULL,
	"daily_summary_time" time DEFAULT '08:00:00' NOT NULL,
	"daily_summary_enabled" boolean DEFAULT true NOT NULL,
	"notifications_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid,
	"context_ttl_minutes" integer DEFAULT 180 NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"user_id" uuid,
	"profile" text
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"due_date" date,
	"due_time" time,
	"priority" "public"."task_priority" DEFAULT 'NORMAL' NOT NULL,
	"status" "public"."task_status" DEFAULT 'ACCEPTED' NOT NULL,
	"completed_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"kind" "public"."reminder_kind" DEFAULT 'CUSTOM' NOT NULL,
	"remind_at" timestamp with time zone NOT NULL,
	"status" "public"."reminder_status" DEFAULT 'PENDING' NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."project_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"type" "public"."project_note_type" DEFAULT 'NOTE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."pending_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assistant_id" uuid NOT NULL,
	"run_id" uuid,
	"action_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "public"."pending_action_status" DEFAULT 'PENDING' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"candidates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"clarification_question" text,
	"result_entity_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."marketing_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"source_type" "public"."marketing_source_type" NOT NULL,
	"url" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_sources_url_unique" UNIQUE("url")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."source_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid,
	"title" text,
	"url" text NOT NULL,
	"content" text,
	"published_at" timestamp with time zone,
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_materials_url_unique" UNIQUE("url")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."content_ideas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"material_id" uuid,
	"title" text NOT NULL,
	"description" text,
	"status" "public"."content_idea_status" DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."publications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idea_id" uuid,
	"title" text,
	"body" text NOT NULL,
	"status" "public"."publication_status" DEFAULT 'DRAFT' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public"."publication_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publication_id" uuid NOT NULL,
	"asset_type" "public"."publication_asset_type" DEFAULT 'IMAGE' NOT NULL,
	"storage_path" text,
	"public_url" text,
	"generation_prompt" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "public"."user_settings" ADD CONSTRAINT "user_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."projects" ADD CONSTRAINT "projects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."tasks" ADD CONSTRAINT "tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."reminders" ADD CONSTRAINT "reminders_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD CONSTRAINT "project_notes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD CONSTRAINT "project_notes_run_id_assistant_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."assistant_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."pending_actions" ADD CONSTRAINT "pending_actions_assistant_id_assistants_id_fk" FOREIGN KEY ("assistant_id") REFERENCES "public"."assistants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."pending_actions" ADD CONSTRAINT "pending_actions_run_id_assistant_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."assistant_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."source_materials" ADD CONSTRAINT "source_materials_source_id_marketing_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."marketing_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."content_ideas" ADD CONSTRAINT "content_ideas_material_id_source_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."source_materials"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."publications" ADD CONSTRAINT "publications_idea_id_content_ideas_id_fk" FOREIGN KEY ("idea_id") REFERENCES "public"."content_ideas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."publication_assets" ADD CONSTRAINT "publication_assets_publication_id_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique_idx" ON "public"."users" USING btree ("email") WHERE ("email" IS NOT NULL);--> statement-breakpoint
CREATE UNIQUE INDEX "user_settings_user_id_unique_idx" ON "public"."user_settings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "projects_active_idx" ON "public"."projects" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "projects_name_idx" ON "public"."projects" USING btree ("name");--> statement-breakpoint
CREATE INDEX "projects_user_id_idx" ON "public"."projects" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tasks_due_date_idx" ON "public"."tasks" USING btree ("due_date","due_time");--> statement-breakpoint
CREATE INDEX "tasks_project_status_idx" ON "public"."tasks" USING btree ("project_id","status","is_active");--> statement-breakpoint
CREATE INDEX "reminders_status_date_idx" ON "public"."reminders" USING btree ("status","remind_at");--> statement-breakpoint
CREATE INDEX "reminders_task_idx" ON "public"."reminders" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "project_notes_project_idx" ON "public"."project_notes" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "pending_actions_assistant_status_created_idx" ON "public"."pending_actions" USING btree ("assistant_id","status","created_at" DESC);--> statement-breakpoint
CREATE INDEX "pending_actions_expires_at_idx" ON "public"."pending_actions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "marketing_sources_active_idx" ON "public"."marketing_sources" USING btree ("is_active","source_type");--> statement-breakpoint
CREATE INDEX "source_materials_source_idx" ON "public"."source_materials" USING btree ("source_id","collected_at");--> statement-breakpoint
CREATE INDEX "content_ideas_status_idx" ON "public"."content_ideas" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "publications_status_idx" ON "public"."publications" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "publication_assets_publication_idx" ON "public"."publication_assets" USING btree ("publication_id");
