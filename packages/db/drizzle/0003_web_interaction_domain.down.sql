CREATE TYPE "public"."domain_slug_v2" AS ENUM ('camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography', 'ui_component', 'art_style', 'diagram');
ALTER TABLE "public"."domains" ALTER COLUMN "slug" TYPE "public"."domain_slug_v2" USING "slug"::text::"public"."domain_slug_v2";
DROP TYPE "public"."domain_slug";
ALTER TYPE "public"."domain_slug_v2" RENAME TO "domain_slug";

DELETE FROM "drizzle"."__drizzle_migrations" WHERE created_at = 1797483531321;
