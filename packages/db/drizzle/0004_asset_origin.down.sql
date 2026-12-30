DROP INDEX IF EXISTS "public"."assets_origin_idx";
ALTER TABLE "public"."assets" DROP COLUMN IF EXISTS "origin";
DROP TYPE IF EXISTS "public"."asset_origin";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE created_at = 1797559502600;
