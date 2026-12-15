import { z } from 'zod'
import { ErrorCodeSchema } from './errors.js'
import { id, text, timestamp, userId } from './internal.js'
import { McpToolNameSchema } from './mcp.js'

export const AuditActionSchema = z.enum([
  'SIGN_IN', 'SIGN_OUT', 'INVITE_CREATE', 'INVITE_REVOKE', 'INVITE_ACCEPT',
  'PASSWORD_RESET_CREATE', 'PASSWORD_RESET_CONSUME', 'USER_ROLE_CHANGE', 'USER_STATUS_CHANGE',
  'GRANT_CREATE', 'GRANT_REVOKE', 'MCP_TOOL_CALL', 'SPACE_UPDATE',
  'ASSET_CREATE', 'ASSET_READ', 'ASSET_UPDATE', 'ASSET_ARCHIVE', 'MEDIA_READ',
  'UPLOAD_INIT', 'UPLOAD_COMPLETE', 'ANNOTATION_CREATE', 'ANNOTATION_UPDATE', 'ANNOTATION_CONFIRM',
  'TECHNIQUE_PROPOSE', 'TECHNIQUE_MERGE', 'COLLECTION_UPDATE', 'CITATION_RECORD', 'PROMPT_COMPILE',
  'AI_SETTINGS_UPDATE', 'AI_BACKFILL', 'AI_INFERENCE', 'SETTINGS_UPDATE',
])

export const AuditOutcomeSchema = z.enum(['SUCCESS', 'DENIED', 'FAILED'])

export const AuditEventInputSchema = z.strictObject({
  requestId: text,
  action: AuditActionSchema,
  outcome: AuditOutcomeSchema,
  actorType: z.enum(['web', 'mcp', 'system']),
  actorUserId: userId.nullish(),
  grantId: id.nullish(),
  tool: McpToolNameSchema.optional(),
  resourceType: z.enum([
    'USER', 'INVITE', 'PASSWORD_RESET', 'GRANT', 'SPACE', 'ASSET', 'UPLOAD_SESSION',
    'ANNOTATION', 'TECHNIQUE', 'COLLECTION', 'CITATION', 'SETTINGS',
  ]).optional(),
  resourceId: text.optional(),
  errorCode: ErrorCodeSchema.optional(),
  // Only AuditService's compile-time and runtime redaction layer may populate
  // details. Never include raw request bodies, headers, tokens, passwords or keys.
  details: z.record(z.string(), z.json()).optional(),
})

export const AuditLogDtoSchema = AuditEventInputSchema.extend({
  id,
  actorName: z.string().nullable().optional(),
  actorEmail: z.string().nullable().optional(),
  createdAt: timestamp,
})

export const DomainEventTypeSchema = z.enum([
  'USER_CHANGED', 'SESSION_REVOKED', 'GRANT_REVOKED', 'SPACE_CHANGED',
  'ASSET_CHANGED', 'ASSET_ARCHIVED', 'ANNOTATIONS_CHANGED', 'TAXONOMY_CHANGED',
  'COLLECTION_CHANGED', 'CITATION_RECORDED', 'SETTINGS_CHANGED',
])

// SSE invalidates cached state. Readers must re-fetch through an authorized route.
export const DomainEventSchema = z.strictObject({
  id,
  type: DomainEventTypeSchema,
  resourceId: id.nullable(),
  occurredAt: timestamp,
})

export type AuditAction = z.infer<typeof AuditActionSchema>
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>
export type AuditEventInput = z.infer<typeof AuditEventInputSchema>
export type AuditLogDto = z.infer<typeof AuditLogDtoSchema>
export type DomainEventType = z.infer<typeof DomainEventTypeSchema>
export type DomainEvent = z.infer<typeof DomainEventSchema>
