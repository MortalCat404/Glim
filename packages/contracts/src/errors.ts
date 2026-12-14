import { z } from 'zod'
import { text } from './internal.js'

export const ErrorCodeSchema = z.enum([
  'UNAUTHORIZED', 'INVALID_CREDENTIALS', 'ACCOUNT_DISABLED',
  'INVITE_INVALID', 'INVITE_EXPIRED', 'INVITE_REVOKED', 'INVITE_ALREADY_USED',
  'PASSWORD_RESET_INVALID', 'PASSWORD_RESET_EXPIRED', 'PASSWORD_RESET_USED', 'SIGNUP_DISABLED',
  'FORBIDDEN', 'INSUFFICIENT_ROLE', 'INSUFFICIENT_SCOPE', 'GRANT_REVOKED', 'GRANT_EXPIRED',
  'CONFIDENTIAL_BLOCKED', 'SANDBOX_DISABLED',
  'NOT_FOUND', 'ASSET_ARCHIVED', 'CONFLICT', 'DUPLICATE_DETECTED', 'IDEMPOTENCY_CONFLICT',
  'VALIDATION_ERROR', 'FILE_TOO_LARGE', 'UNSUPPORTED_MEDIA_TYPE', 'INVALID_FILE_SIGNATURE',
  'UPLOAD_SESSION_EXPIRED', 'UPLOAD_SESSION_INVALID', 'MEDIA_PROCESSING_FAILED', 'SSRF_BLOCKED',
  'AI_ENGINE_DISABLED', 'AI_PROVIDER_ERROR', 'RATE_LIMITED', 'INTERNAL_ERROR',
])

export const ApiErrorSchema = z.strictObject({
  code: ErrorCodeSchema,
  message: text,
  requestId: text,
  details: z.record(z.string(), z.json()).optional(),
  retryable: z.boolean().optional(),
})

export type ErrorCode = z.infer<typeof ErrorCodeSchema>
export type ApiError = z.infer<typeof ApiErrorSchema>
