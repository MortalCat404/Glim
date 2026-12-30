import { z } from 'zod'

export const UserRoleSchema = z.enum(['MEMBER', 'CURATOR', 'ADMIN'])
export const UserStatusSchema = z.enum(['ACTIVE', 'DISABLED'])
// PROJECT_SPACE is reserved for V1.
export const SpaceTypeSchema = z.enum(['TEAM_PUBLIC', 'PERSONAL_DRAFT', 'PROJECT_SPACE'])
export const LicenseTypeSchema = z.enum([
  'INTERNAL_ORIGINAL', 'COMMERCIAL', 'EXTERNAL_INSPIRATION', 'CONFIDENTIAL',
])
export const MediaTypeSchema = z.enum(['IMAGE', 'VIDEO', 'UI_MOTION'])
export const AssetOriginSchema = z.enum(['TEAM', 'SEED'])
export const MotionEntryKindSchema = z.enum(['CODE', 'RECORDING', 'IDEA'])
export const AssetStatusSchema = z.enum(['ACTIVE', 'ARCHIVED'])
export const ProcessStateSchema = z.enum(['PENDING', 'PROCESSING', 'READY', 'FAILED'])
export const AnnotationStateSchema = z.enum(['AI', 'CONFIRMED'])
export const AnnotationScopeTypeSchema = z.enum(['WHOLE', 'TIME_RANGE', 'REGION'])
export const TechniqueRelationTypeSchema = z.enum(['CONFUSABLE', 'RELATED'])
export const TechniqueStatusSchema = z.enum(['ACTIVE', 'PROPOSED', 'MERGED', 'DEPRECATED'])
export const McpScopeSchema = z.enum(['glim:read', 'glim:cite', 'glim:inbox:write'])
export const PromptTargetSchema = z.enum([
  'VIDEO_GEN', 'IMAGE_GEN', 'CODE_AGENT', 'GENERAL_CHAT', 'COLLEAGUE',
])
export const StorageDriverSchema = z.enum(['local', 's3', 'aliyun-oss'])
export const AiEngineModeSchema = z.enum(['DISABLED', 'CLOUD_API', 'SELF_HOSTED'])
export const UploadSessionStatusSchema = z.enum([
  'INITIATED', 'UPLOADED', 'COMPLETED', 'EXPIRED', 'ABORTED',
])
export const CitationSourceSchema = z.enum(['WEB_COPY', 'WEB_BASKET', 'MCP_AGENT', 'COLLECTION'])
export const MediaVariantSchema = z.enum([
  'original', 'poster', 'thumb_480', 'thumb_640', 'filmstrip', 'clip_preview', 'vlm_grid',
])
export const LocaleSchema = z.enum(['zh-CN', 'en'])
export const DomainSlugSchema = z.enum([
  'camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography',
  'ui_component', 'art_style', 'diagram', 'web_interaction',
])

export type UserRole = z.infer<typeof UserRoleSchema>
export type UserStatus = z.infer<typeof UserStatusSchema>
export type SpaceType = z.infer<typeof SpaceTypeSchema>
export type LicenseType = z.infer<typeof LicenseTypeSchema>
export type MediaType = z.infer<typeof MediaTypeSchema>
export type AssetOrigin = z.infer<typeof AssetOriginSchema>
export type MotionEntryKind = z.infer<typeof MotionEntryKindSchema>
export type AssetStatus = z.infer<typeof AssetStatusSchema>
export type ProcessState = z.infer<typeof ProcessStateSchema>
export type AnnotationState = z.infer<typeof AnnotationStateSchema>
export type AnnotationScopeType = z.infer<typeof AnnotationScopeTypeSchema>
export type TechniqueRelationType = z.infer<typeof TechniqueRelationTypeSchema>
export type TechniqueStatus = z.infer<typeof TechniqueStatusSchema>
export type McpScope = z.infer<typeof McpScopeSchema>
export type PromptTarget = z.infer<typeof PromptTargetSchema>
export type StorageDriver = z.infer<typeof StorageDriverSchema>
export type AiEngineMode = z.infer<typeof AiEngineModeSchema>
export type UploadSessionStatus = z.infer<typeof UploadSessionStatusSchema>
export type CitationSource = z.infer<typeof CitationSourceSchema>
export type MediaVariant = z.infer<typeof MediaVariantSchema>
export type Locale = z.infer<typeof LocaleSchema>
export type DomainSlug = z.infer<typeof DomainSlugSchema>

export const UPLOAD_LIMITS_BYTES = Object.freeze({
  IMAGE: 20 * 1024 * 1024,
  VIDEO: 200 * 1024 * 1024,
  UI_MOTION_CODE: 512 * 1024,
} as const)
export const PASSWORD_MIN_LENGTH = 10
export const INVITE_DEFAULT_TTL_HOURS = 72
export const PASSWORD_RESET_DEFAULT_TTL_MINUTES = 30

export const DOMAIN_MEDIA_APPLICABILITY = Object.freeze({
  VIDEO: Object.freeze(['camera_movement', 'lighting', 'motion', 'art_style', 'editing', 'color', 'composition', 'typography'] as const),
  IMAGE: Object.freeze(['lighting', 'art_style', 'diagram', 'composition', 'color', 'typography'] as const),
  UI_MOTION: Object.freeze(['motion', 'web_interaction', 'art_style', 'diagram', 'ui_component', 'typography'] as const),
} satisfies Record<MediaType, readonly DomainSlug[]>)
