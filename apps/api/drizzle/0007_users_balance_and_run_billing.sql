ALTER TABLE "public"."users" ADD COLUMN "balance_usd" numeric(12, 6) DEFAULT '0.985000' NOT NULL;--> statement-breakpoint
INSERT INTO "public"."users" ("display_name", "balance_usd")
SELECT 'Основной пользователь', '0.985000'::numeric(12, 6)
WHERE NOT EXISTS (SELECT 1 FROM "public"."users");--> statement-breakpoint
ALTER TABLE "public"."assistant_runs" ADD COLUMN "billed_cost_usd" numeric(12, 6) DEFAULT '0.000000' NOT NULL;--> statement-breakpoint
UPDATE "public"."assistant_runs" AS ar
SET "billed_cost_usd" = COALESCE(
  (
    SELECT ROUND(SUM(
      CASE
        WHEN jsonb_typeof(kv.value) = 'number' THEN (kv.value::text)::numeric
        ELSE 0::numeric
      END
    ), 6)
    FROM jsonb_each(ar."costs") AS kv(key, value)
  ),
  0::numeric(12, 6)
);
