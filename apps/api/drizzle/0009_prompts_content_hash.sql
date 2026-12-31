ALTER TABLE "public"."prompts" ADD COLUMN IF NOT EXISTS "content_hash" text;--> statement-breakpoint
UPDATE "public"."prompts" SET "content_hash" = encode(sha256(convert_to("text", 'UTF8')), 'hex') WHERE "content_hash" IS NULL;--> statement-breakpoint
ALTER TABLE "public"."prompts" ALTER COLUMN "content_hash" SET NOT NULL;
