DROP INDEX IF EXISTS "public"."assets_unindexed_search_idx";
DROP INDEX IF EXISTS "public"."assets_source_domain_idx";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE created_at = 1797737202915;
