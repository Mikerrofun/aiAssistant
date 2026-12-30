ALTER TABLE "public"."reminders" ADD COLUMN IF NOT EXISTS "is_approximate" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_enum e ON e.enumtypid = t.oid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'reminder_kind' AND e.enumlabel = 'DUE'
  ) THEN
    ALTER TABLE "public"."reminders" ALTER COLUMN "kind" DROP DEFAULT;
    ALTER TYPE "public"."reminder_kind" RENAME TO "reminder_kind_old";
    CREATE TYPE "public"."reminder_kind" AS ENUM ('DAY_BEFORE', 'ON_DUE_DATE', 'CUSTOM', 'OVERDUE_3_DAYS');
    ALTER TABLE "public"."reminders"
      ALTER COLUMN "kind" TYPE "public"."reminder_kind"
      USING (
        CASE
          WHEN "kind"::text = 'DUE' THEN 'ON_DUE_DATE'
          ELSE "kind"::text
        END
      )::"public"."reminder_kind";
    ALTER TABLE "public"."reminders" ALTER COLUMN "kind" SET DEFAULT 'CUSTOM'::"public"."reminder_kind";
    DROP TYPE "public"."reminder_kind_old";
  END IF;
END $$;
