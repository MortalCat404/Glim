CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM ('MEMBER', 'CURATOR', 'ADMIN');
--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM ('ACTIVE', 'DISABLED');
--> statement-breakpoint
CREATE TYPE "public"."space_type" AS ENUM ('TEAM_PUBLIC', 'PERSONAL_DRAFT', 'PROJECT_SPACE');
--> statement-breakpoint
CREATE TYPE "public"."license_type" AS ENUM ('INTERNAL_ORIGINAL', 'COMMERCIAL', 'EXTERNAL_INSPIRATION', 'CONFIDENTIAL');
--> statement-breakpoint
CREATE TYPE "public"."media_type" AS ENUM ('IMAGE', 'VIDEO', 'UI_MOTION');
--> statement-breakpoint
CREATE TYPE "public"."motion_entry_kind" AS ENUM ('CODE', 'RECORDING', 'IDEA');
--> statement-breakpoint
CREATE TYPE "public"."asset_status" AS ENUM ('ACTIVE', 'ARCHIVED');
--> statement-breakpoint
CREATE TYPE "public"."process_state" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');
--> statement-breakpoint
CREATE TYPE "public"."annotation_state" AS ENUM ('AI', 'CONFIRMED');
--> statement-breakpoint
CREATE TYPE "public"."annotation_scope_type" AS ENUM ('WHOLE', 'TIME_RANGE', 'REGION');
--> statement-breakpoint
CREATE TYPE "public"."technique_relation_type" AS ENUM ('CONFUSABLE', 'RELATED');
--> statement-breakpoint
CREATE TYPE "public"."technique_status" AS ENUM ('ACTIVE', 'PROPOSED', 'MERGED', 'DEPRECATED');
--> statement-breakpoint
CREATE TYPE "public"."storage_driver" AS ENUM ('local', 's3', 'aliyun-oss');
--> statement-breakpoint
CREATE TYPE "public"."upload_session_status" AS ENUM ('INITIATED', 'UPLOADED', 'COMPLETED', 'EXPIRED', 'ABORTED');
--> statement-breakpoint
CREATE TYPE "public"."citation_source" AS ENUM ('WEB_COPY', 'WEB_BASKET', 'MCP_AGENT', 'COLLECTION');
--> statement-breakpoint
CREATE TYPE "public"."prompt_target" AS ENUM ('VIDEO_GEN', 'IMAGE_GEN', 'CODE_AGENT', 'GENERAL_CHAT', 'COLLEAGUE');
--> statement-breakpoint
CREATE TYPE "public"."locale" AS ENUM ('zh-CN', 'en');
--> statement-breakpoint
CREATE TYPE "public"."domain_slug" AS ENUM ('camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography');
--> statement-breakpoint
CREATE TYPE "public"."audit_action" AS ENUM ('SIGN_IN', 'SIGN_OUT', 'INVITE_CREATE', 'INVITE_REVOKE', 'INVITE_ACCEPT', 'PASSWORD_RESET_CREATE', 'PASSWORD_RESET_CONSUME', 'USER_ROLE_CHANGE', 'USER_STATUS_CHANGE', 'GRANT_CREATE', 'GRANT_REVOKE', 'MCP_TOOL_CALL', 'SPACE_UPDATE', 'ASSET_CREATE', 'ASSET_READ', 'ASSET_UPDATE', 'ASSET_ARCHIVE', 'MEDIA_READ', 'UPLOAD_INIT', 'UPLOAD_COMPLETE', 'ANNOTATION_CREATE', 'ANNOTATION_UPDATE', 'ANNOTATION_CONFIRM', 'TECHNIQUE_PROPOSE', 'TECHNIQUE_MERGE', 'COLLECTION_UPDATE', 'CITATION_RECORD', 'PROMPT_COMPILE', 'AI_SETTINGS_UPDATE', 'AI_BACKFILL', 'AI_INFERENCE', 'SETTINGS_UPDATE');
--> statement-breakpoint
CREATE TYPE "public"."audit_outcome" AS ENUM ('SUCCESS', 'DENIED', 'FAILED');
--> statement-breakpoint
CREATE TYPE "public"."audit_actor_type" AS ENUM ('web', 'mcp', 'system');
--> statement-breakpoint
CREATE TYPE "public"."audit_resource_type" AS ENUM ('USER', 'INVITE', 'PASSWORD_RESET', 'GRANT', 'SPACE', 'ASSET', 'UPLOAD_SESSION', 'ANNOTATION', 'TECHNIQUE', 'COLLECTION', 'CITATION', 'SETTINGS');
--> statement-breakpoint
CREATE TYPE "public"."mcp_tool_name" AS ENUM ('search_assets', 'get_asset', 'search_techniques', 'get_technique', 'list_taxonomy', 'compose_reference_prompt', 'record_citation', 'submit_draft', 'list_inbox', 'suggest_annotations');
--> statement-breakpoint
CREATE TYPE "public"."system_setting_key" AS ENUM ('APP_NAME', 'DEFAULT_LOCALE', 'AI_ENGINE_MODE', 'AI_ENGINE_ENDPOINT', 'AI_ENGINE_MODEL', 'AI_ENGINE_API_KEY', 'AI_MAX_FRAMES', 'AI_MIN_CONFIDENCE', 'WEBHOOK_ENABLED', 'WEBHOOK_PROVIDER', 'WEBHOOK_URL', 'WEBHOOK_SECRET', 'WEBHOOK_CHANNEL');
--> statement-breakpoint
CREATE TYPE "public"."domain_event_type" AS ENUM ('USER_CHANGED', 'SESSION_REVOKED', 'GRANT_REVOKED', 'SPACE_CHANGED', 'ASSET_CHANGED', 'ASSET_ARCHIVED', 'ANNOTATIONS_CHANGED', 'TAXONOMY_CHANGED', 'COLLECTION_CHANGED', 'CITATION_RECORDED', 'SETTINGS_CHANGED');
--> statement-breakpoint
CREATE TABLE "public"."users" (
  "id" text PRIMARY KEY,
  "email" text NOT NULL,
  "name" text NOT NULL,
  "email_verified" boolean NOT NULL DEFAULT false,
  "image" text,
  "role" "public"."user_role" NOT NULL DEFAULT 'MEMBER',
  "status" "public"."user_status" NOT NULL DEFAULT 'ACTIVE',
  "locale" "public"."locale" NOT NULL DEFAULT 'zh-CN',
  "disabled_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "users_email_unique" UNIQUE ("email"),
  CONSTRAINT "users_disabled_at_check" CHECK (
    ("status" = 'ACTIVE' AND "disabled_at" IS NULL)
    OR ("status" = 'DISABLED' AND "disabled_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "public"."user_invites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "token_hash" text NOT NULL,
  "role" "public"."user_role" NOT NULL DEFAULT 'MEMBER',
  "invited_email" text,
  "invited_name" text,
  "created_by" text,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "accepted_user_id" text,
  "revoked_at" timestamptz,
  "revoked_by" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "user_invites_token_hash_unique" UNIQUE ("token_hash"),
  CONSTRAINT "user_invites_token_hash_check" CHECK ("token_hash" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "user_invites_consumption_check" CHECK (NOT ("used_at" IS NOT NULL AND "revoked_at" IS NOT NULL)),
  CONSTRAINT "user_invites_expiry_check" CHECK ("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE TABLE "public"."password_resets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "token_hash" text NOT NULL,
  "user_id" text NOT NULL,
  "created_by" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "revoked_at" timestamptz,
  "revoked_by" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "password_resets_token_hash_unique" UNIQUE ("token_hash"),
  CONSTRAINT "password_resets_token_hash_check" CHECK ("token_hash" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "password_resets_consumption_check" CHECK (NOT ("used_at" IS NOT NULL AND "revoked_at" IS NOT NULL)),
  CONSTRAINT "password_resets_expiry_check" CHECK ("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE TABLE "public"."external_identities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" text NOT NULL,
  "provider" text NOT NULL,
  "subject" text NOT NULL,
  "email" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "external_identities_provider_subject_unique" UNIQUE ("provider", "subject")
);
--> statement-breakpoint
CREATE TABLE "public"."agent_grants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" text NOT NULL,
  "client_id" text NOT NULL,
  "client_name" text NOT NULL,
  "scopes" text[] NOT NULL,
  "allow_confidential_read" boolean NOT NULL DEFAULT false,
  "last_used_at" timestamptz,
  "expires_at" timestamptz,
  "revoked_at" timestamptz,
  "revoked_by" text,
  "revoke_reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "agent_grants_scopes_check" CHECK (cardinality("scopes") > 0
    AND "scopes" <@ ARRAY['glim:read','glim:cite','glim:inbox:write']::text[])
);
--> statement-breakpoint
CREATE TABLE "public"."spaces" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "slug" text NOT NULL,
  "name" text NOT NULL,
  "type" "public"."space_type" NOT NULL,
  "owner_id" text,
  "embargo_until" timestamptz,
  "description" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "spaces_slug_unique" UNIQUE ("slug"),
  CONSTRAINT "spaces_embargo_check" CHECK ("embargo_until" IS NULL OR "type" = 'PROJECT_SPACE')
);
--> statement-breakpoint
CREATE TABLE "public"."space_members" (
  "space_id" uuid NOT NULL,
  "user_id" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "space_members_space_id_user_id_pk" PRIMARY KEY ("space_id", "user_id")
);
--> statement-breakpoint
CREATE TABLE "public"."domains" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "slug" "public"."domain_slug" NOT NULL,
  "name_zh" text NOT NULL,
  "name_en" text NOT NULL,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "domains_slug_unique" UNIQUE ("slug")
);
--> statement-breakpoint
CREATE TABLE "public"."techniques" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "domain_id" uuid NOT NULL,
  "name_zh" text NOT NULL,
  "name_en" text NOT NULL,
  "aliases_zh" text[] NOT NULL DEFAULT '{}'::text[],
  "aliases_en" text[] NOT NULL DEFAULT '{}'::text[],
  "summary_zh" text NOT NULL DEFAULT '',
  "summary_en" text NOT NULL DEFAULT '',
  "implementation_guide_zh" text NOT NULL DEFAULT '',
  "implementation_guide_en" text NOT NULL DEFAULT '',
  "prompt_snippet_zh" text NOT NULL DEFAULT '',
  "prompt_snippet_en" text NOT NULL DEFAULT '',
  "rhythm_tags" text[] NOT NULL DEFAULT '{}'::text[],
  "demo_asset_id" uuid,
  "status" "public"."technique_status" NOT NULL DEFAULT 'ACTIVE',
  "merged_into_id" uuid,
  "proposed_by" text,
  "approved_by" text,
  "search_tokens" text NOT NULL DEFAULT '',
  "search_vector" tsvector,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "techniques_code_unique" UNIQUE ("code"),
  CONSTRAINT "techniques_code_check" CHECK ("code" ~ '^T-[0-9]+$'),
  CONSTRAINT "techniques_not_self_check" CHECK ("merged_into_id" IS DISTINCT FROM "id"),
  CONSTRAINT "techniques_merge_target_check" CHECK ("status" <> 'MERGED' OR "merged_into_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "public"."technique_relations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "technique_id" uuid NOT NULL,
  "related_technique_id" uuid NOT NULL,
  "type" "public"."technique_relation_type" NOT NULL,
  "comparison_note_zh" text,
  "comparison_note_en" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "technique_relations_pair_type_unique" UNIQUE ("technique_id", "related_technique_id", "type"),
  CONSTRAINT "technique_relations_not_self_check" CHECK ("technique_id" <> "related_technique_id")
);
--> statement-breakpoint
CREATE TABLE "public"."assets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "owner_id" text NOT NULL,
  "space_type" "public"."space_type" NOT NULL DEFAULT 'TEAM_PUBLIC',
  "space_id" uuid,
  "license_type" "public"."license_type" NOT NULL DEFAULT 'INTERNAL_ORIGINAL',
  "license_info" text,
  "media_type" "public"."media_type" NOT NULL,
  "title" text,
  "why_saved" text,
  "source_url" text,
  "source_domain" text,
  "status" "public"."asset_status" NOT NULL DEFAULT 'ACTIVE',
  "archived_at" timestamptz,
  "archived_by" text,
  "archive_reason" text,
  "process_state" "public"."process_state" NOT NULL DEFAULT 'PENDING',
  "process_error" text,
  "current_version" integer NOT NULL DEFAULT 1,
  "original_storage_key" text,
  "mime_type" text,
  "size_bytes" bigint,
  "sha256" text,
  "phash" bit(64),
  "width" integer,
  "height" integer,
  "duration_ms" integer,
  "thumb_hash" text,
  "dominant_colors" text[] NOT NULL DEFAULT '{}'::text[],
  "motion_kind" "public"."motion_entry_kind",
  "motion_code" text,
  "motion_params" jsonb,
  "motion_idea" jsonb,
  "use_tags" text[] NOT NULL DEFAULT '{}'::text[],
  "style_tags" text[] NOT NULL DEFAULT '{}'::text[],
  "completeness" smallint NOT NULL DEFAULT 0,
  "is_featured" boolean NOT NULL DEFAULT false,
  "featured_rank" integer,
  "citation_count" integer NOT NULL DEFAULT 0,
  "search_tokens" text NOT NULL DEFAULT '',
  "search_vector" tsvector,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "assets_code_unique" UNIQUE ("code"),
  CONSTRAINT "assets_code_check" CHECK ("code" ~ '^A-[0-9]+$'),
  CONSTRAINT "assets_project_space_check" CHECK ("space_type" <> 'PROJECT_SPACE' OR "space_id" IS NOT NULL),
  CONSTRAINT "assets_archive_check" CHECK (
    ("status" = 'ACTIVE' AND "archived_at" IS NULL)
    OR ("status" = 'ARCHIVED' AND "archived_at" IS NOT NULL AND "archive_reason" IS NOT NULL)),
  CONSTRAINT "assets_completeness_check" CHECK ("completeness" >= 0 AND "completeness" <= 100),
  CONSTRAINT "assets_current_version_check" CHECK ("current_version" >= 1),
  CONSTRAINT "assets_citation_count_check" CHECK ("citation_count" >= 0),
  CONSTRAINT "assets_size_bytes_check" CHECK ("size_bytes" IS NULL OR "size_bytes" > 0),
  CONSTRAINT "assets_sha256_check" CHECK ("sha256" IS NULL OR "sha256" ~ '^[a-fA-F0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "public"."asset_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "asset_id" uuid NOT NULL,
  "version" integer NOT NULL,
  "storage_key" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" bigint NOT NULL,
  "sha256" text,
  "phash" bit(64),
  "width" integer,
  "height" integer,
  "duration_ms" integer,
  "derivatives_manifest" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "process_state" "public"."process_state" NOT NULL DEFAULT 'PENDING',
  "process_error" text,
  "created_by" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "asset_versions_asset_version_unique" UNIQUE ("asset_id", "version"),
  CONSTRAINT "asset_versions_version_check" CHECK ("version" >= 1),
  CONSTRAINT "asset_versions_size_bytes_check" CHECK ("size_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "public"."annotations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "asset_id" uuid NOT NULL,
  "technique_id" uuid NOT NULL,
  "state" "public"."annotation_state" NOT NULL DEFAULT 'CONFIRMED',
  "scope_type" "public"."annotation_scope_type" NOT NULL DEFAULT 'WHOLE',
  "start_ms" integer,
  "end_ms" integer,
  "region" jsonb,
  "motion_params" jsonb,
  "note" text,
  "confidence" real,
  "created_by" text,
  "confirmed_by" text,
  "confirmed_at" timestamptz,
  "rejected_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "annotations_confidence_check" CHECK (
    "confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)),
  CONSTRAINT "annotations_scope_check" CHECK (
    ("scope_type" = 'WHOLE' AND "start_ms" IS NULL AND "end_ms" IS NULL AND "region" IS NULL)
    OR ("scope_type" = 'TIME_RANGE' AND "start_ms" IS NOT NULL AND "end_ms" IS NOT NULL
      AND "start_ms" >= 0 AND "end_ms" > "start_ms" AND "region" IS NULL)
    OR ("scope_type" = 'REGION' AND "region" IS NOT NULL AND "start_ms" IS NULL AND "end_ms" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "public"."collections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" text NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "is_shared" boolean NOT NULL DEFAULT false,
  "is_favorite" boolean NOT NULL DEFAULT false,
  "is_pinned" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "public"."collection_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "collection_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "sort_order" integer NOT NULL DEFAULT 0,
  "note" text,
  "added_by" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "collection_items_collection_asset_unique" UNIQUE ("collection_id", "asset_id")
);
--> statement-breakpoint
CREATE TABLE "public"."citations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "asset_id" uuid NOT NULL,
  "user_id" text NOT NULL,
  "grant_id" uuid,
  "source" "public"."citation_source" NOT NULL,
  "target" "public"."prompt_target",
  "collection_id" uuid,
  "idempotency_key" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "citations_user_idempotency_unique" UNIQUE ("user_id", "idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "public"."upload_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" text NOT NULL,
  "file_name" text NOT NULL,
  "mime_type" text NOT NULL,
  "media_type" "public"."media_type" NOT NULL,
  "size_bytes" bigint NOT NULL,
  "declared_sha256" text,
  "storage_driver" "public"."storage_driver" NOT NULL,
  "tmp_storage_key" text NOT NULL,
  "multipart_upload_id" text,
  "status" "public"."upload_session_status" NOT NULL DEFAULT 'INITIATED',
  "actual_size_bytes" bigint,
  "detected_mime_type" text,
  "asset_id" uuid,
  "expires_at" timestamptz NOT NULL,
  "completed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "upload_sessions_tmp_storage_key_unique" UNIQUE ("tmp_storage_key"),
  CONSTRAINT "upload_sessions_size_bytes_check" CHECK ("size_bytes" > 0),
  CONSTRAINT "upload_sessions_actual_size_check" CHECK ("actual_size_bytes" IS NULL OR "actual_size_bytes" > 0),
  CONSTRAINT "upload_sessions_sha256_check" CHECK ("declared_sha256" IS NULL OR "declared_sha256" ~ '^[a-fA-F0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "public"."audit_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "request_id" text NOT NULL,
  "action" "public"."audit_action" NOT NULL,
  "outcome" "public"."audit_outcome" NOT NULL,
  "actor_type" "public"."audit_actor_type" NOT NULL,
  "actor_user_id" text,
  "grant_id" uuid,
  "tool" "public"."mcp_tool_name",
  "resource_type" "public"."audit_resource_type",
  "resource_id" text,
  "error_code" text,
  "details" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "public"."system_settings" (
  "key" "public"."system_setting_key" PRIMARY KEY,
  "value" jsonb,
  "encrypted_secret" text,
  "version" integer NOT NULL DEFAULT 1,
  "updated_by" text,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "public"."domain_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "type" "public"."domain_event_type" NOT NULL,
  "resource_id" uuid,
  "occurred_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "public"."user_invites" ADD CONSTRAINT "user_invites_created_by_users_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."user_invites" ADD CONSTRAINT "user_invites_accepted_user_id_users_id_fk"
  FOREIGN KEY ("accepted_user_id") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."user_invites" ADD CONSTRAINT "user_invites_revoked_by_users_id_fk"
  FOREIGN KEY ("revoked_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."password_resets" ADD CONSTRAINT "password_resets_user_id_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "public"."users" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."password_resets" ADD CONSTRAINT "password_resets_created_by_users_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."users" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "public"."password_resets" ADD CONSTRAINT "password_resets_revoked_by_users_id_fk"
  FOREIGN KEY ("revoked_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."external_identities" ADD CONSTRAINT "external_identities_user_id_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "public"."users" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."agent_grants" ADD CONSTRAINT "agent_grants_user_id_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "public"."users" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."agent_grants" ADD CONSTRAINT "agent_grants_revoked_by_users_id_fk"
  FOREIGN KEY ("revoked_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."spaces" ADD CONSTRAINT "spaces_owner_id_users_id_fk"
  FOREIGN KEY ("owner_id") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."space_members" ADD CONSTRAINT "space_members_space_id_spaces_id_fk"
  FOREIGN KEY ("space_id") REFERENCES "public"."spaces" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."space_members" ADD CONSTRAINT "space_members_user_id_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "public"."users" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."techniques" ADD CONSTRAINT "techniques_domain_id_domains_id_fk"
  FOREIGN KEY ("domain_id") REFERENCES "public"."domains" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "public"."techniques" ADD CONSTRAINT "techniques_demo_asset_id_assets_id_fk"
  FOREIGN KEY ("demo_asset_id") REFERENCES "public"."assets" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."techniques" ADD CONSTRAINT "techniques_merged_into_id_techniques_id_fk"
  FOREIGN KEY ("merged_into_id") REFERENCES "public"."techniques" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."techniques" ADD CONSTRAINT "techniques_proposed_by_users_id_fk"
  FOREIGN KEY ("proposed_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."techniques" ADD CONSTRAINT "techniques_approved_by_users_id_fk"
  FOREIGN KEY ("approved_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."technique_relations" ADD CONSTRAINT "technique_relations_technique_id_techniques_id_fk"
  FOREIGN KEY ("technique_id") REFERENCES "public"."techniques" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."technique_relations" ADD CONSTRAINT "technique_relations_related_technique_id_techniques_id_fk"
  FOREIGN KEY ("related_technique_id") REFERENCES "public"."techniques" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."assets" ADD CONSTRAINT "assets_owner_id_users_id_fk"
  FOREIGN KEY ("owner_id") REFERENCES "public"."users" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "public"."assets" ADD CONSTRAINT "assets_space_id_spaces_id_fk"
  FOREIGN KEY ("space_id") REFERENCES "public"."spaces" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "public"."assets" ADD CONSTRAINT "assets_archived_by_users_id_fk"
  FOREIGN KEY ("archived_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."asset_versions" ADD CONSTRAINT "asset_versions_asset_id_assets_id_fk"
  FOREIGN KEY ("asset_id") REFERENCES "public"."assets" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."asset_versions" ADD CONSTRAINT "asset_versions_created_by_users_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."users" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "public"."annotations" ADD CONSTRAINT "annotations_asset_id_assets_id_fk"
  FOREIGN KEY ("asset_id") REFERENCES "public"."assets" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."annotations" ADD CONSTRAINT "annotations_technique_id_techniques_id_fk"
  FOREIGN KEY ("technique_id") REFERENCES "public"."techniques" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "public"."annotations" ADD CONSTRAINT "annotations_created_by_users_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."annotations" ADD CONSTRAINT "annotations_confirmed_by_users_id_fk"
  FOREIGN KEY ("confirmed_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."collections" ADD CONSTRAINT "collections_owner_id_users_id_fk"
  FOREIGN KEY ("owner_id") REFERENCES "public"."users" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."collection_items" ADD CONSTRAINT "collection_items_collection_id_collections_id_fk"
  FOREIGN KEY ("collection_id") REFERENCES "public"."collections" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."collection_items" ADD CONSTRAINT "collection_items_asset_id_assets_id_fk"
  FOREIGN KEY ("asset_id") REFERENCES "public"."assets" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."collection_items" ADD CONSTRAINT "collection_items_added_by_users_id_fk"
  FOREIGN KEY ("added_by") REFERENCES "public"."users" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "public"."citations" ADD CONSTRAINT "citations_asset_id_assets_id_fk"
  FOREIGN KEY ("asset_id") REFERENCES "public"."assets" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."citations" ADD CONSTRAINT "citations_user_id_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "public"."users" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "public"."citations" ADD CONSTRAINT "citations_grant_id_agent_grants_id_fk"
  FOREIGN KEY ("grant_id") REFERENCES "public"."agent_grants" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."citations" ADD CONSTRAINT "citations_collection_id_collections_id_fk"
  FOREIGN KEY ("collection_id") REFERENCES "public"."collections" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."upload_sessions" ADD CONSTRAINT "upload_sessions_owner_id_users_id_fk"
  FOREIGN KEY ("owner_id") REFERENCES "public"."users" ("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "public"."upload_sessions" ADD CONSTRAINT "upload_sessions_asset_id_assets_id_fk"
  FOREIGN KEY ("asset_id") REFERENCES "public"."assets" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk"
  FOREIGN KEY ("actor_user_id") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."audit_logs" ADD CONSTRAINT "audit_logs_grant_id_agent_grants_id_fk"
  FOREIGN KEY ("grant_id") REFERENCES "public"."agent_grants" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "public"."system_settings" ADD CONSTRAINT "system_settings_updated_by_users_id_fk"
  FOREIGN KEY ("updated_by") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX "agent_grants_user_revoked_idx" ON "public"."agent_grants" ("user_id", "revoked_at");
--> statement-breakpoint
CREATE INDEX "agent_grants_client_user_idx" ON "public"."agent_grants" ("client_id", "user_id");
--> statement-breakpoint
CREATE INDEX "space_members_user_space_idx" ON "public"."space_members" ("user_id", "space_id");
--> statement-breakpoint
CREATE INDEX "techniques_domain_status_idx" ON "public"."techniques" ("domain_id", "status");
--> statement-breakpoint
CREATE INDEX "techniques_search_vector_gin" ON "public"."techniques" USING gin ("search_vector");
--> statement-breakpoint
CREATE INDEX "techniques_search_tokens_trgm_gin" ON "public"."techniques" USING gin ("search_tokens" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "assets_perm_public_idx" ON "public"."assets" ("status", "space_type", "license_type", "created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "assets_perm_owner_idx" ON "public"."assets" ("owner_id", "space_type", "status", "created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "assets_space_status_idx" ON "public"."assets" ("space_id", "status") WHERE "space_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "assets_sha256_idx" ON "public"."assets" ("sha256") WHERE "sha256" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "assets_source_url_idx" ON "public"."assets" ("source_url") WHERE "source_url" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "assets_search_vector_gin" ON "public"."assets" USING gin ("search_vector");
--> statement-breakpoint
CREATE INDEX "assets_search_tokens_trgm_gin" ON "public"."assets" USING gin ("search_tokens" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "annotations_asset_state_idx" ON "public"."annotations" ("asset_id", "state");
--> statement-breakpoint
CREATE INDEX "annotations_technique_state_idx" ON "public"."annotations" ("technique_id", "state");
--> statement-breakpoint
CREATE UNIQUE INDEX "collections_one_favorite_per_user_idx" ON "public"."collections" ("owner_id") WHERE "is_favorite" = true;
--> statement-breakpoint
CREATE INDEX "collection_items_collection_order_idx" ON "public"."collection_items" ("collection_id", "sort_order");
--> statement-breakpoint
CREATE INDEX "citations_asset_created_idx" ON "public"."citations" ("asset_id", "created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "citations_grant_created_idx" ON "public"."citations" ("grant_id", "created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "upload_sessions_owner_status_idx" ON "public"."upload_sessions" ("owner_id", "status");
--> statement-breakpoint
CREATE INDEX "upload_sessions_expires_idx" ON "public"."upload_sessions" ("expires_at");
--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "public"."audit_logs" ("created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "audit_logs_actor_created_idx" ON "public"."audit_logs" ("actor_user_id", "created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "audit_logs_grant_created_idx" ON "public"."audit_logs" ("grant_id", "created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "audit_logs_action_created_idx" ON "public"."audit_logs" ("action", "created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "domain_events_occurred_idx" ON "public"."domain_events" ("occurred_at" DESC NULLS LAST);
