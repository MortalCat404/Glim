import type { McpScope } from '@glim/contracts'
import { sql } from 'drizzle-orm'
import { boolean, check, index, pgTable, text, unique } from 'drizzle-orm/pg-core'
import { createdAt, instant, timestamps, uuidKey } from './common.js'
import { locale, userRole, userStatus } from './enums.js'

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  role: userRole('role').notNull().default('MEMBER'),
  status: userStatus('status').notNull().default('ACTIVE'),
  locale: locale('locale').notNull().default('zh-CN'),
  disabledAt: instant('disabled_at'),
  ...timestamps(),
}, t => [
  check('users_disabled_at_check', sql`
    (${t.status} = 'ACTIVE' AND ${t.disabledAt} IS NULL)
    OR (${t.status} = 'DISABLED' AND ${t.disabledAt} IS NOT NULL)`),
])

export const userInvites = pgTable('user_invites', {
  id: uuidKey(),
  tokenHash: text('token_hash').notNull().unique(),
  role: userRole('role').notNull().default('MEMBER'),
  invitedEmail: text('invited_email'),
  invitedName: text('invited_name'),
  // The first admin invite is issued before there is an authenticated user.
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  expiresAt: instant('expires_at').notNull(),
  usedAt: instant('used_at'),
  acceptedUserId: text('accepted_user_id').references(() => users.id, { onDelete: 'set null' }),
  revokedAt: instant('revoked_at'),
  revokedBy: text('revoked_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, t => [
  check('user_invites_token_hash_check', sql`${t.tokenHash} ~ '^[a-f0-9]{64}$'`),
  check('user_invites_consumption_check', sql`NOT (${t.usedAt} IS NOT NULL AND ${t.revokedAt} IS NOT NULL)`),
  check('user_invites_expiry_check', sql`${t.expiresAt} > ${t.createdAt}`),
])

export const passwordResets = pgTable('password_resets', {
  id: uuidKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdBy: text('created_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  expiresAt: instant('expires_at').notNull(),
  usedAt: instant('used_at'),
  revokedAt: instant('revoked_at'),
  revokedBy: text('revoked_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, t => [
  check('password_resets_token_hash_check', sql`${t.tokenHash} ~ '^[a-f0-9]{64}$'`),
  check('password_resets_consumption_check', sql`NOT (${t.usedAt} IS NOT NULL AND ${t.revokedAt} IS NOT NULL)`),
  check('password_resets_expiry_check', sql`${t.expiresAt} > ${t.createdAt}`),
])

export const externalIdentities = pgTable('external_identities', {
  id: uuidKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  subject: text('subject').notNull(),
  email: text('email'),
  ...timestamps(),
}, t => [
  unique('external_identities_provider_subject_unique').on(t.provider, t.subject),
])

export const agentGrants = pgTable('agent_grants', {
  id: uuidKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  clientId: text('client_id').notNull(),
  clientName: text('client_name').notNull(),
  scopes: text('scopes').array().$type<McpScope[]>().notNull(),
  allowConfidentialRead: boolean('allow_confidential_read').notNull().default(false),
  lastUsedAt: instant('last_used_at'),
  expiresAt: instant('expires_at'),
  revokedAt: instant('revoked_at'),
  revokedBy: text('revoked_by').references(() => users.id, { onDelete: 'set null' }),
  revokeReason: text('revoke_reason'),
  createdAt: createdAt(),
}, t => [
  check('agent_grants_scopes_check', sql`cardinality(${t.scopes}) > 0
    AND ${t.scopes} <@ ARRAY['glim:read','glim:cite','glim:inbox:write']::text[]`),
  index('agent_grants_user_revoked_idx').on(t.userId, t.revokedAt),
  index('agent_grants_client_user_idx').on(t.clientId, t.userId),
])
