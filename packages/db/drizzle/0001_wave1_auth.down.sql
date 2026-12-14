DROP TABLE IF EXISTS "public"."oauth_access_tokens";
DROP TABLE IF EXISTS "public"."oauth_refresh_tokens";
DROP TABLE IF EXISTS "public"."oauth_consents";
DROP TABLE IF EXISTS "public"."oauth_client_resources";
DROP TABLE IF EXISTS "public"."oauth_resources";
DROP TABLE IF EXISTS "public"."oauth_clients";
DROP TABLE IF EXISTS "public"."oauth_client_assertions";
DROP TABLE IF EXISTS "public"."sessions";
DROP TABLE IF EXISTS "public"."accounts";
DROP TABLE IF EXISTS "public"."verifications";

DELETE FROM "drizzle"."__drizzle_migrations" WHERE created_at = 1797223768944;
