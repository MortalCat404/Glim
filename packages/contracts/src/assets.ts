import { z } from 'zod'
import {
  AnnotationScopeTypeSchema, AnnotationStateSchema, AssetOriginSchema, AssetStatusSchema, LicenseTypeSchema,
  MediaTypeSchema, MotionEntryKindSchema, ProcessStateSchema, SpaceTypeSchema, UPLOAD_LIMITS_BYTES,
} from './enums.js'
import {
  assetCode, count, fraction, httpUrl, id, sha256, tags, text, timestamp, timestamps, userId,
} from './internal.js'

export const NormalizedRegionSchema = z.strictObject({
  x: fraction,
  y: fraction,
  width: fraction,
  height: fraction,
  label: text.optional(),
})

export const MotionIdeaSpecSchema = z.strictObject({
  trigger: text,
  change: text,
  endState: text,
})

export const CaptureRangeSchema = z.strictObject({
  startMs: count,
  endMs: count,
}).refine(value => value.endMs > value.startMs, 'End must be after start')

export const MotionParamsSchema = z.strictObject({
  durationMs: count.optional(),
  easing: text.optional(),
  spring: z.strictObject({
    stiffness: z.number().positive().optional(),
    damping: z.number().nonnegative().optional(),
    mass: z.number().positive().optional(),
  }).optional(),
  displacement: z.strictObject({ x: z.number(), y: z.number() }).optional(),
  delayMs: count.optional(),
  specPoints: z.array(text.max(240)).max(12).optional(),
  askAi: text.max(500).optional(),
  keepTiming: z.boolean().optional(),
  captureRangeMs: CaptureRangeSchema.optional(),
  extra: z.record(z.string(), z.json()).optional(),
})

export function hasUiMotionOnlyParams(params: z.infer<typeof MotionParamsSchema> | null | undefined): boolean {
  if (!params) return false
  return params.durationMs !== undefined || params.easing !== undefined || params.spring !== undefined
    || params.displacement !== undefined || params.delayMs !== undefined
}

const annotation = z.strictObject({
  techniqueId: id,
  scopeType: AnnotationScopeTypeSchema,
  startMs: count.nullish(),
  endMs: count.nullish(),
  region: NormalizedRegionSchema.nullish(),
  note: text.nullish(),
  motionParams: MotionParamsSchema.nullish(),
})
const annotationPatch = annotation.partial()

// A patch may leave the scope intact. Replacing it supplies the entire new geometry.
// Null represents an absent column when the same checks run on a read DTO.
function checkScope(value: z.infer<typeof annotationPatch>, ctx: z.RefinementCtx) {
  const { scopeType, startMs, endMs, region } = value
  if (scopeType === undefined) {
    if (startMs !== undefined || endMs !== undefined || region !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['scopeType'], message: 'Geometry changes require a scope' })
    }
    return
  }
  if (scopeType === 'TIME_RANGE') {
    if (startMs == null) {
      ctx.addIssue({ code: 'custom', path: ['startMs'], message: 'A start time is required' })
    }
    if (endMs == null || (startMs != null && endMs <= startMs)) {
      ctx.addIssue({ code: 'custom', path: ['endMs'], message: 'End must be after start' })
    }
  } else if (startMs != null || endMs != null) {
    ctx.addIssue({ code: 'custom', path: ['scopeType'], message: 'Times require TIME_RANGE' })
  }

  if (scopeType === 'REGION' && region == null) {
    ctx.addIssue({ code: 'custom', path: ['region'], message: 'A region is required' })
  } else if (scopeType !== 'REGION' && region != null) {
    ctx.addIssue({ code: 'custom', path: ['region'], message: 'A region requires REGION' })
  }
}

export const AnnotationDtoSchema = annotation.extend({
  id,
  assetId: id,
  state: AnnotationStateSchema,
  confidence: fraction.nullable(),
  ...timestamps,
}).superRefine(checkScope)

// Asset and annotation IDs come from the route. Only confirmation changes state.
export const CreateAnnotationRequestSchema = annotation.superRefine(checkScope)
export const UpdateAnnotationRequestSchema = annotationPatch.superRefine(checkScope)
  .refine(value => Object.keys(value).length > 0, 'Provide an annotation change')
export const ConfirmAnnotationRequestSchema = annotationPatch.superRefine(checkScope)

const motionCode = z.string().refine(value => value.trim().length > 0, 'Empty motion code')
  .refine(value => new TextEncoder().encode(value).byteLength <= UPLOAD_LIMITS_BYTES.UI_MOTION_CODE,
    'Motion code exceeds 512 KiB')

const metadata = z.strictObject({
  title: text.nullable(),
  whySaved: text.nullable(),
  sourceUrl: httpUrl.nullable(),
  licenseType: LicenseTypeSchema,
  licenseInfo: text.nullable(),
  spaceType: SpaceTypeSchema,
  spaceId: id.nullable(),
  motionParams: MotionParamsSchema.nullable(),
  useTags: tags,
  styleTags: tags,
})

const dimensions = {
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  durationMs: count.nullable(),
  sha256: sha256.nullable(),
  phash: z.string().regex(/^[01]{64}$/).nullable(),
}

export const AssetDtoSchema = metadata.extend({
  id,
  code: assetCode,
  ownerId: userId,
  sourceDomain: text.nullable(),
  mediaType: MediaTypeSchema,
  origin: AssetOriginSchema,
  status: AssetStatusSchema,
  processState: ProcessStateSchema,
  processError: text.nullable(),
  currentVersion: z.int().positive(),
  ...dimensions,
  thumbHash: text.nullable(),
  dominantColors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)),
  motionKind: MotionEntryKindSchema.nullable(),
  motionCode: motionCode.nullable(),
  motionIdea: MotionIdeaSpecSchema.nullable(),
  completeness: z.int().min(0).max(100),
  isFeatured: z.boolean(),
  citationCount: count,
  annotations: z.array(AnnotationDtoSchema),
  ...timestamps,
})

// Keep this allowlist independent of the full asset, including future media fields.
export const AssetTombstoneDtoSchema = z.strictObject({
  id,
  code: assetCode,
  status: z.literal('ARCHIVED'),
  archivedAt: timestamp,
  archiveReason: text,
})

export const AssetVersionDtoSchema = z.strictObject({
  id,
  assetId: id,
  version: z.int().positive(),
  mimeType: text,
  sizeBytes: z.int().positive(),
  ...dimensions,
  createdBy: userId,
  createdAt: timestamp,
})

// A source alone is sufficient. The service can infer type and kind from the
// upload session, URL, code or idea. A source URL can also credit an upload.
export const CreateAssetRequestSchema = metadata.partial().extend({
  uploadSessionId: id.optional(),
  mediaType: MediaTypeSchema.optional(),
  motionKind: MotionEntryKindSchema.optional(),
  motionCode: motionCode.optional(),
  motionIdea: MotionIdeaSpecSchema.optional(),
}).superRefine((value, ctx) => {
  const { uploadSessionId, sourceUrl, mediaType, motionKind, motionCode, motionIdea } = value
  if (!uploadSessionId && !sourceUrl && !motionCode && !motionIdea) {
    ctx.addIssue({ code: 'custom', message: 'Provide an upload, URL, motion code or idea' })
  }
  if ([uploadSessionId, motionCode, motionIdea].filter(Boolean).length > 1) {
    ctx.addIssue({ code: 'custom', message: 'Choose one capture input' })
  }
  if (mediaType && mediaType !== 'UI_MOTION' && (motionKind || motionCode || motionIdea || hasUiMotionOnlyParams(value.motionParams))) {
    ctx.addIssue({ code: 'custom', path: ['mediaType'], message: 'Motion fields require UI_MOTION' })
  }
  const inferredKind = motionCode ? 'CODE' : motionIdea ? 'IDEA' : 'RECORDING'
  if (motionKind && motionKind !== inferredKind) {
    ctx.addIssue({ code: 'custom', path: ['motionKind'], message: 'Kind does not match capture input' })
  }
})

export const UpdateAssetRequestSchema = metadata.partial().extend({
  motionCode: motionCode.optional(),
  motionIdea: MotionIdeaSpecSchema.optional(),
}).refine(value => Object.keys(value).length > 0, 'Provide an asset change')
  .refine(value => !(value.motionCode && value.motionIdea), 'Choose one motion input')

export const ArchiveAssetRequestSchema = z.strictObject({ confirm: z.literal(true), reason: text })

export const DuplicateMatchDtoSchema = z.strictObject({
  assetId: id,
  code: assetCode,
  matchType: z.enum(['SHA256', 'PHASH', 'SOURCE_URL']),
  hammingDistance: count.max(64).nullable(),
})

export type CaptureRange = z.infer<typeof CaptureRangeSchema>
export type NormalizedRegion = z.infer<typeof NormalizedRegionSchema>
export type MotionIdeaSpec = z.infer<typeof MotionIdeaSpecSchema>
export type MotionParams = z.infer<typeof MotionParamsSchema>
export type AnnotationDto = z.infer<typeof AnnotationDtoSchema>
export type CreateAnnotationRequest = z.infer<typeof CreateAnnotationRequestSchema>
export type UpdateAnnotationRequest = z.infer<typeof UpdateAnnotationRequestSchema>
export type ConfirmAnnotationRequest = z.infer<typeof ConfirmAnnotationRequestSchema>
export type AssetDto = z.infer<typeof AssetDtoSchema>
export type AssetTombstoneDto = z.infer<typeof AssetTombstoneDtoSchema>
export type AssetVersionDto = z.infer<typeof AssetVersionDtoSchema>
export type CreateAssetRequest = z.infer<typeof CreateAssetRequestSchema>
export type UpdateAssetRequest = z.infer<typeof UpdateAssetRequestSchema>
export type ArchiveAssetRequest = z.infer<typeof ArchiveAssetRequestSchema>
export type DuplicateMatchDto = z.infer<typeof DuplicateMatchDtoSchema>
