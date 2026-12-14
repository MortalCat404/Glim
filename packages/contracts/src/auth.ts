import { z } from 'zod'
import {
  LocaleSchema, McpScopeSchema, PASSWORD_MIN_LENGTH, SpaceTypeSchema, UserRoleSchema,
  UserStatusSchema,
} from './enums.js'
import { id, text, timestamp, timestamps, userId } from './internal.js'

const credentials = {
  token: z.string().min(1),
  password: z.string().min(PASSWORD_MIN_LENGTH),
}

export const UserDtoSchema = z.strictObject({
  id: userId,
  email: z.email(),
  name: text,
  role: UserRoleSchema,
  status: UserStatusSchema,
  locale: LocaleSchema,
  ...timestamps,
})

export const CreateInviteRequestSchema = z.strictObject({
  role: UserRoleSchema,
  name: text.optional(),
  email: z.email().optional(),
})

// Only the create responses may carry one-time paths. Never persist them in read DTOs.
export const CreateInviteResponseSchema = z.strictObject({
  invitePath: z.string().regex(/^\/invite\/[A-Za-z0-9_-]+$/),
  expiresAt: timestamp,
})

export const UserInviteDtoSchema = z.strictObject({
  id,
  role: UserRoleSchema,
  name: text.nullable(),
  email: z.email().nullable(),
  createdBy: userId,
  createdAt: timestamp,
  expiresAt: timestamp,
  usedAt: timestamp.nullable(),
  revokedAt: timestamp.nullable(),
  acceptedUserId: userId.nullable(),
})

export const AcceptInviteRequestSchema = z.strictObject({
  ...credentials,
  email: z.email(),
  name: text,
})

export const CreatePasswordResetRequestSchema = z.strictObject({ userId })
export const CreatePasswordResetResponseSchema = z.strictObject({
  resetPath: z.string().regex(/^\/reset-password\/[A-Za-z0-9_-]+$/),
  expiresAt: timestamp,
})
export const ConsumePasswordResetRequestSchema = z.strictObject(credentials)

export const AgentGrantDtoSchema = z.strictObject({
  id,
  userId,
  clientId: text,
  clientName: text,
  scopes: z.array(McpScopeSchema),
  allowConfidentialRead: z.boolean(),
  createdAt: timestamp,
  expiresAt: timestamp.nullable(),
  revokedAt: timestamp.nullable(),
  lastUsedAt: timestamp.nullable(),
})

export const RevokeAgentGrantRequestSchema = z.strictObject({ grantId: id })

export const SpaceDtoSchema = z.strictObject({
  id,
  name: text,
  type: SpaceTypeSchema,
  ownerId: userId.nullable(),
  embargoUntil: timestamp.nullable(),
  ...timestamps,
})

// Reserved for V1 SSO. Provider credentials stay on the server.
export const ExternalIdentityDtoSchema = z.strictObject({
  id,
  userId,
  provider: text,
  subject: text,
  createdAt: timestamp,
})

export type UserDto = z.infer<typeof UserDtoSchema>
export type CreateInviteRequest = z.infer<typeof CreateInviteRequestSchema>
export type CreateInviteResponse = z.infer<typeof CreateInviteResponseSchema>
export type UserInviteDto = z.infer<typeof UserInviteDtoSchema>
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>
export type CreatePasswordResetRequest = z.infer<typeof CreatePasswordResetRequestSchema>
export type CreatePasswordResetResponse = z.infer<typeof CreatePasswordResetResponseSchema>
export type ConsumePasswordResetRequest = z.infer<typeof ConsumePasswordResetRequestSchema>
export type AgentGrantDto = z.infer<typeof AgentGrantDtoSchema>
export type RevokeAgentGrantRequest = z.infer<typeof RevokeAgentGrantRequestSchema>
export type SpaceDto = z.infer<typeof SpaceDtoSchema>
export type ExternalIdentityDto = z.infer<typeof ExternalIdentityDtoSchema>
