CREATE TYPE "public"."assistant_run_source" AS ENUM('voice', 'text');--> statement-breakpoint
CREATE TYPE "public"."assistant_run_stage" AS ENUM('created', 'stt', 'validation', 'done', 'failed');--> statement-breakpoint
ALTER TABLE "assistant_runs" ADD COLUMN "source" "assistant_run_source";--> statement-breakpoint
UPDATE "assistant_runs" SET "source" = 'voice' WHERE "source" IS NULL;--> statement-breakpoint
ALTER TABLE "assistant_runs" ALTER COLUMN "source" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "assistant_runs" ADD COLUMN "stage" "assistant_run_stage" DEFAULT 'created' NOT NULL;--> statement-breakpoint
ALTER TABLE "assistant_runs" ADD COLUMN "costs" jsonb;--> statement-breakpoint
UPDATE "assistant_runs" AS r SET "costs" = c."costs" FROM "assistant_costs" AS c WHERE c."run_id" = r."id";--> statement-breakpoint
ALTER TABLE "assistant_runs" DROP COLUMN "updated_at";--> statement-breakpoint
DROP TABLE "assistant_costs";