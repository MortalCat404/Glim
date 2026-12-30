import { pgEnum } from 'drizzle-orm/pg-core'

// Keep generation independent of a contracts build. Tests compare every value and its order.
export const userRole = pgEnum('user_role', ['MEMBER', 'CURATOR', 'ADMIN'])
export const userStatus = pgEnum('user_status', ['ACTIVE', 'DISABLED'])
export const spaceType = pgEnum('space_type', ['TEAM_PUBLIC', 'PERSONAL_DRAFT', 'PROJECT_SPACE'])
export const licenseType = pgEnum('license_type', [
  'INTERNAL_ORIGINAL', 'COMMERCIAL', 'EXTERNAL_INSPIRATION', 'CONFIDENTIAL',
])
export const mediaType = pgEnum('media_type', ['IMAGE', 'VIDEO', 'UI_MOTION'])
export const assetOrigin = pgEnum('asset_origin', ['TEAM', 'SEED'])
export const motionEntryKind = pgEnum('motion_entry_kind', ['CODE', 'RECORDING', 'IDEA'])
export const assetStatus = pgEnum('asset_status', ['ACTIVE', 'ARCHIVED'])
export const processState = pgEnum('process_state', ['PENDING', 'PROCESSING', 'READY', 'FAILED'])
export const annotationState = pgEnum('annotation_state', ['AI', 'CONFIRMED'])
export const annotationScopeType = pgEnum('annotation_scope_type', ['WHOLE', 'TIME_RANGE', 'REGION'])
export const techniqueRelationType = pgEnum('technique_relation_type', ['CONFUSABLE', 'RELATED'])
export const techniqueStatus = pgEnum('technique_status', ['ACTIVE', 'PROPOSED', 'MERGED', 'DEPRECATED'])
export const storageDriver = pgEnum('storage_driver', ['local', 's3', 'aliyun-oss'])
export const uploadSessionStatus = pgEnum('upload_session_status', [
  'INITIATED', 'UPLOADED', 'COMPLETED', 'EXPIRED', 'ABORTED',
])
export const citationSource = pgEnum('citation_source', [
  'WEB_COPY', 'WEB_BASKET', 'MCP_AGENT', 'COLLECTION',
])
export const promptTarget = pgEnum('prompt_target', [
  'VIDEO_GEN', 'IMAGE_GEN', 'CODE_AGENT', 'GENERAL_CHAT', 'COLLEAGUE',
])
export const locale = pgEnum('locale', ['zh-CN', 'en'])
export const domainSlug = pgEnum('domain_slug', [
  'camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography',
  'ui_component', 'art_style', 'diagram', 'web_interaction',
])
export const auditAction = pgEnum('audit_action', [
  'SIGN_IN', 'SIGN_OUT', 'INVITE_CREATE', 'INVITE_REVOKE', 'INVITE_ACCEPT', 'PASSWORD_RESET_CREATE',
  'PASSWORD_RESET_CONSUME', 'USER_ROLE_CHANGE', 'USER_STATUS_CHANGE', 'GRANT_CREATE', 'GRANT_REVOKE',
  'MCP_TOOL_CALL', 'SPACE_UPDATE', 'ASSET_CREATE', 'ASSET_READ', 'ASSET_UPDATE', 'ASSET_ARCHIVE',
  'MEDIA_READ', 'UPLOAD_INIT', 'UPLOAD_COMPLETE', 'ANNOTATION_CREATE', 'ANNOTATION_UPDATE',
  'ANNOTATION_CONFIRM', 'TECHNIQUE_PROPOSE', 'TECHNIQUE_MERGE', 'COLLECTION_UPDATE',
  'CITATION_RECORD', 'PROMPT_COMPILE', 'AI_SETTINGS_UPDATE', 'AI_BACKFILL', 'AI_INFERENCE',
  'SETTINGS_UPDATE',
])
export const auditOutcome = pgEnum('audit_outcome', ['SUCCESS', 'DENIED', 'FAILED'])
export const auditActorType = pgEnum('audit_actor_type', ['web', 'mcp', 'system'])
export const auditResourceType = pgEnum('audit_resource_type', [
  'USER', 'INVITE', 'PASSWORD_RESET', 'GRANT', 'SPACE', 'ASSET', 'UPLOAD_SESSION', 'ANNOTATION',
  'TECHNIQUE', 'COLLECTION', 'CITATION', 'SETTINGS',
])
export const mcpToolName = pgEnum('mcp_tool_name', [
  'search_assets', 'get_asset', 'search_techniques', 'get_technique', 'list_taxonomy',
  'compose_reference_prompt', 'record_citation', 'submit_draft', 'list_inbox', 'suggest_annotations',
])
export const systemSettingKey = pgEnum('system_setting_key', [
  'APP_NAME', 'DEFAULT_LOCALE', 'AI_ENGINE_MODE', 'AI_ENGINE_ENDPOINT', 'AI_ENGINE_MODEL',
  'AI_ENGINE_API_KEY', 'AI_MAX_FRAMES', 'AI_MIN_CONFIDENCE', 'WEBHOOK_ENABLED', 'WEBHOOK_PROVIDER',
  'WEBHOOK_URL', 'WEBHOOK_SECRET', 'WEBHOOK_CHANNEL',
])
export const domainEventType = pgEnum('domain_event_type', [
  'USER_CHANGED', 'SESSION_REVOKED', 'GRANT_REVOKED', 'SPACE_CHANGED', 'ASSET_CHANGED',
  'ASSET_ARCHIVED', 'ANNOTATIONS_CHANGED', 'TAXONOMY_CHANGED', 'COLLECTION_CHANGED',
  'CITATION_RECORDED', 'SETTINGS_CHANGED',
])
