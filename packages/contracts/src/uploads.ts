import { z } from 'zod'
import { AssetDtoSchema, CreateAssetRequestSchema, DuplicateMatchDtoSchema } from './assets.js'
import {
  MediaTypeSchema, StorageDriverSchema, UPLOAD_LIMITS_BYTES, UploadSessionStatusSchema,
} from './enums.js'
import { httpUrl, id, sha256, text, timestamp, userId } from './internal.js'

export const InitUploadRequestSchema = z.strictObject({
  fileName: text,
  mimeType: text,
  mediaType: MediaTypeSchema,
  sizeBytes: z.int().positive(),
  sha256: sha256.optional(),
}).superRefine(({ mediaType, sizeBytes }, ctx) => {
  // UI_MOTION uploads are recordings. Inline code is checked as UTF-8 in assets.
  const limit = mediaType === 'IMAGE' ? UPLOAD_LIMITS_BYTES.IMAGE : UPLOAD_LIMITS_BYTES.VIDEO
  if (sizeBytes > limit) {
    ctx.addIssue({ code: 'custom', path: ['sizeBytes'], message: 'FILE_TOO_LARGE' })
  }
})

// Only this response may contain a temporary upload authorization.
export const InitUploadResponseSchema = z.strictObject({
  sessionId: id,
  uploadUrl: z.union([httpUrl, z.string().regex(/^\/(?![\/\\])\S+$/)]),
  method: z.enum(['PUT', 'POST']),
  headers: z.record(z.string(), z.string()),
  fields: z.record(z.string(), z.string()).optional(),
  expiresAt: timestamp,
})

const metadata = CreateAssetRequestSchema.shape
export const CompleteUploadRequestSchema = z.strictObject({
  sessionId: id,
  title: metadata.title,
  whySaved: metadata.whySaved,
  sourceUrl: metadata.sourceUrl,
  spaceType: metadata.spaceType,
  spaceId: metadata.spaceId,
  licenseType: metadata.licenseType,
  etag: text.optional(),
  parts: z.array(z.strictObject({
    partNumber: z.int().positive(),
    etag: text,
  })).min(1).optional(),
})

export const CompleteUploadResponseSchema = z.strictObject({
  asset: AssetDtoSchema,
  duplicates: z.array(DuplicateMatchDtoSchema),
})

export const SetAssetCoverRequestSchema = z.strictObject({
  sessionId: id,
})

export const UploadSessionDtoSchema = InitUploadRequestSchema.safeExtend({
  id,
  ownerId: userId,
  storageDriver: StorageDriverSchema,
  status: UploadSessionStatusSchema,
  assetId: id.nullable(),
  createdAt: timestamp,
  expiresAt: timestamp,
  completedAt: timestamp.nullable(),
})

export type InitUploadRequest = z.infer<typeof InitUploadRequestSchema>
export type InitUploadResponse = z.infer<typeof InitUploadResponseSchema>
export type CompleteUploadRequest = z.infer<typeof CompleteUploadRequestSchema>
export type CompleteUploadResponse = z.infer<typeof CompleteUploadResponseSchema>
export type SetAssetCoverRequest = z.infer<typeof SetAssetCoverRequestSchema>
export type UploadSessionDto = z.infer<typeof UploadSessionDtoSchema>
