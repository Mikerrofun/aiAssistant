ALTER TABLE "assistant_runs" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "assistant_runs" ADD COLUMN "stage" text;--> statement-breakpoint
ALTER TABLE "assistant_runs" ADD COLUMN "costs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "assistant_runs"
SET "source" = "pipeline_stats"->>'inputSource'
WHERE "pipeline_stats"->>'inputSource' IN ('voice', 'text');--> statement-breakpoint
UPDATE "assistant_runs"
SET "stage" = 'done'
WHERE "status" = 'DONE';--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('public.assistant_costs') IS NOT NULL THEN
    UPDATE "assistant_runs" AS r
    SET "costs" = COALESCE(c."costs", '{}'::jsonb)
    FROM "assistant_costs" AS c
    WHERE c."run_id" = r."id";
    DROP TABLE "assistant_costs";
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "assistant_runs" DROP COLUMN "updated_at";
