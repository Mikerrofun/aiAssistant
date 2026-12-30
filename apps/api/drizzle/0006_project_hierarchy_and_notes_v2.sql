CREATE TYPE "public"."project_priority" AS ENUM('P1', 'P2', 'P3');--> statement-breakpoint
CREATE TYPE "public"."project_lifecycle" AS ENUM('PERMANENT', 'TEMPORARY', 'PLANNED', 'SUPPORTING', 'EXPLORATORY');--> statement-breakpoint
CREATE TYPE "public"."agreement_status" AS ENUM('TENTATIVE', 'CONFIRMED', 'REVISED', 'CANCELLED');--> statement-breakpoint
ALTER TABLE "public"."projects" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "public"."projects" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "public"."projects" ADD COLUMN "priority" "public"."project_priority" DEFAULT 'P2' NOT NULL;--> statement-breakpoint
ALTER TABLE "public"."projects" ADD COLUMN "lifecycle" "public"."project_lifecycle" DEFAULT 'PERMANENT' NOT NULL;--> statement-breakpoint
ALTER TABLE "public"."projects" ADD COLUMN "role_summary" text;--> statement-breakpoint
ALTER TABLE "public"."projects" ADD COLUMN "rules" text;--> statement-breakpoint
ALTER TABLE "public"."projects" ADD CONSTRAINT "projects_parent_id_projects_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."projects" ADD CONSTRAINT "projects_parent_not_self_check" CHECK ("parent_id" IS NULL OR "parent_id" <> "id");--> statement-breakpoint
CREATE INDEX "projects_parent_id_idx" ON "public"."projects" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "projects_priority_active_idx" ON "public"."projects" USING btree ("is_active","priority","parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "projects_slug_unique_idx" ON "public"."projects" USING btree ("slug") WHERE ("slug" IS NOT NULL);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."enforce_project_max_depth"()
RETURNS trigger AS $$
DECLARE
  parent_parent_id uuid;
  has_children boolean;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'Project cannot be its own parent (id=%)', NEW.id;
  END IF;

  SELECT p.parent_id INTO parent_parent_id
  FROM "public"."projects" p
  WHERE p.id = NEW.parent_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent project not found (parent_id=%)', NEW.parent_id;
  END IF;

  IF parent_parent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Maximum project nesting depth is 2 (parent_id=% is already a subproject)', NEW.parent_id;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT EXISTS (
      SELECT 1 FROM "public"."projects" c WHERE c.parent_id = NEW.id
    ) INTO has_children;

    IF has_children THEN
      RAISE EXCEPTION 'Cannot turn a root project with subprojects into a subproject (id=%)', NEW.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "projects_enforce_max_depth_trg"
BEFORE INSERT OR UPDATE OF "parent_id" ON "public"."projects"
FOR EACH ROW
EXECUTE FUNCTION "public"."enforce_project_max_depth"();--> statement-breakpoint
ALTER TABLE "public"."tasks" ADD COLUMN "owner" text;--> statement-breakpoint
ALTER TABLE "public"."tasks" ADD COLUMN "assignee" text;--> statement-breakpoint
ALTER TABLE "public"."tasks" ADD COLUMN "next_step" text;--> statement-breakpoint
CREATE INDEX "tasks_assignee_idx" ON "public"."tasks" USING btree ("assignee") WHERE ("assignee" IS NOT NULL AND "is_active" = true);--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD COLUMN "agreement_status" "public"."agreement_status";--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD COLUMN "superseded_by_id" uuid;--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD COLUMN "metadata" jsonb;--> statement-breakpoint
UPDATE "public"."project_notes" SET "agreement_status" = 'TENTATIVE' WHERE "type" = 'AGREEMENT' AND "agreement_status" IS NULL;--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD CONSTRAINT "project_notes_superseded_by_id_project_notes_id_fk" FOREIGN KEY ("superseded_by_id") REFERENCES "public"."project_notes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD CONSTRAINT "project_notes_agreement_status_check" CHECK ("type" = 'AGREEMENT' OR "agreement_status" IS NULL);--> statement-breakpoint
ALTER TABLE "public"."project_notes" ADD CONSTRAINT "project_notes_superseded_not_self_check" CHECK ("superseded_by_id" IS NULL OR "superseded_by_id" <> "id");--> statement-breakpoint
CREATE INDEX "project_notes_active_idx" ON "public"."project_notes" USING btree ("project_id","is_active","created_at" DESC);--> statement-breakpoint
CREATE INDEX "project_notes_type_status_idx" ON "public"."project_notes" USING btree ("project_id","type","agreement_status") WHERE ("is_active" = true);--> statement-breakpoint
CREATE INDEX "project_notes_superseded_by_idx" ON "public"."project_notes" USING btree ("superseded_by_id") WHERE ("superseded_by_id" IS NOT NULL);
