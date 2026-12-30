CREATE TYPE "public"."domain_slug_v1" AS ENUM ('camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography');
ALTER TABLE "public"."domains" ALTER COLUMN "slug" TYPE "public"."domain_slug_v1" USING "slug"::text::"public"."domain_slug_v1";
DROP TYPE "public"."domain_slug";
ALTER TYPE "public"."domain_slug_v1" RENAME TO "domain_slug";

DELETE FROM "drizzle"."__drizzle_migrations" WHERE created_at = 1797355611689;
