UPDATE "assistant_runs"
SET "costs" = COALESCE(
  (
    SELECT jsonb_object_agg(
      entry.key,
      CASE
        WHEN jsonb_typeof(entry.value) = 'object'
          THEN COALESCE(entry.value -> 'costUsd', 'null'::jsonb)
        ELSE entry.value
      END
    )
    FROM jsonb_each("assistant_runs"."costs") AS entry
  ),
  '{}'::jsonb
)
WHERE EXISTS (
  SELECT 1
  FROM jsonb_each("assistant_runs"."costs") AS entry
  WHERE jsonb_typeof(entry.value) = 'object'
);--> statement-breakpoint
UPDATE "assistant_runs"
SET "pipeline_stats" = NULLIF(
  jsonb_strip_nulls(
    jsonb_build_object(
      'validationRun',
      NULLIF(
        CASE
          WHEN "pipeline_stats" -> 'llm' ->> 'errorCode' IS NOT NULL
            THEN jsonb_build_array("pipeline_stats" -> 'llm' ->> 'errorCode')
          ELSE '[]'::jsonb
        END
        || CASE
          WHEN jsonb_typeof("pipeline_stats" -> 'llm' -> 'errors') = 'array'
            THEN "pipeline_stats" -> 'llm' -> 'errors'
          ELSE '[]'::jsonb
        END,
        '[]'::jsonb
      )
    )
  ),
  '{}'::jsonb
)
WHERE "pipeline_stats" IS NOT NULL
  AND "pipeline_stats" ? 'llm';--> statement-breakpoint
UPDATE "assistant_runs"
SET "pipeline_stats" = NULL
WHERE "pipeline_stats" IS NOT NULL
  AND "pipeline_stats" ? 'version';
