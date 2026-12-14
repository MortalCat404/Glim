import { z } from 'zod'
import {
  AssetStatusSchema, LicenseTypeSchema, McpScopeSchema, SpaceTypeSchema,
  UserRoleSchema, UserStatusSchema,
} from './enums.js'
import { ErrorCodeSchema } from './errors.js'
import { id, timestamp, userId } from './internal.js'

const actor = {
  userId,
  role: UserRoleSchema,
  status: UserStatusSchema,
  projectSpaceIds: z.array(id),
}

export const WebActorContextSchema = z.strictObject({
  type: z.literal('web'),
  ...actor,
})

export const McpActorContextSchema = z.strictObject({
  type: z.literal('mcp'),
  ...actor,
  grantId: id,
  grantRevoked: z.boolean(),
  grantExpiresAt: timestamp.nullable(),
  scopes: z.array(McpScopeSchema),
  allowConfidentialRead: z.boolean(),
})

export const ActorContextSchema = z.discriminatedUnion('type', [
  WebActorContextSchema, McpActorContextSchema,
])

export const AssetPolicyTargetSchema = z.strictObject({
  id,
  ownerId: userId,
  spaceType: SpaceTypeSchema,
  spaceId: id.nullable(),
  spaceEmbargoUntil: timestamp.nullable(),
  licenseType: LicenseTypeSchema,
  status: AssetStatusSchema,
})

export const PolicyCapabilitiesSchema = z.strictObject({
  canView: z.boolean(),
  canReadMedia: z.boolean(),
  canEdit: z.boolean(),
  canArchive: z.boolean(),
  canExportPrompt: z.boolean(),
  canReadViaAgent: z.boolean(),
  canSendToCloudAI: z.boolean(),
})

export const PolicyDenyReasonSchema = z.strictObject({
  capability: PolicyCapabilitiesSchema.keyof(),
  code: ErrorCodeSchema.extract([
    'ACCOUNT_DISABLED', 'FORBIDDEN', 'INSUFFICIENT_ROLE', 'INSUFFICIENT_SCOPE',
    'GRANT_REVOKED', 'GRANT_EXPIRED', 'CONFIDENTIAL_BLOCKED', 'ASSET_ARCHIVED',
  ]),
})

export const PolicyDecisionSchema = z.strictObject({
  capabilities: PolicyCapabilitiesSchema,
  canViewTombstone: z.boolean(),
  effectiveSpaceType: SpaceTypeSchema,
  requiresInspirationGuardrail: z.boolean(),
  denyReasons: z.array(PolicyDenyReasonSchema),
})

export type WebActorContext = z.infer<typeof WebActorContextSchema>
export type McpActorContext = z.infer<typeof McpActorContextSchema>
export type ActorContext = z.infer<typeof ActorContextSchema>
export type AssetPolicyTarget = z.infer<typeof AssetPolicyTargetSchema>
export type PolicyCapabilities = z.infer<typeof PolicyCapabilitiesSchema>
export type PolicyDenyReason = z.infer<typeof PolicyDenyReasonSchema>
export type PolicyDecision = z.infer<typeof PolicyDecisionSchema>
