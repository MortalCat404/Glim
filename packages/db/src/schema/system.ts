import { index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { type AuditDetails, createdAt, instant, updatedAt, uuidKey } from './common.js'
import {
  auditAction, auditActorType, auditOutcome, auditResourceType, domainEventType, mcpToolName,
  systemSettingKey,
} from './enums.js'
import { agentGrants, users } from './identity.js'

export const auditLogs = pgTable('audit_logs', {
  id: uuidKey(),
  requestId: text('request_id').notNull(),
  action: auditAction('action').notNull(),
  outcome: auditOutcome('outcome').notNull(),
  actorType: auditActorType('actor_type').notNull(),
  actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  grantId: uuid('grant_id').references(() => agentGrants.id, { onDelete: 'set null' }),
  tool: mcpToolName('tool'),
  resourceType: auditResourceType('resource_type'),
  resourceId: text('resource_id'),
  errorCode: text('error_code'),
  details: jsonb('details').$type<AuditDetails>(),
  createdAt: createdAt(),
}, t => [
  index('audit_logs_created_idx').on(t.createdAt.desc()),
  index('audit_logs_actor_created_idx').on(t.actorUserId, t.createdAt.desc()),
  index('audit_logs_grant_created_idx').on(t.grantId, t.createdAt.desc()),
  index('audit_logs_action_created_idx').on(t.action, t.createdAt.desc()),
])

export const systemSettings = pgTable('system_settings', {
  key: systemSettingKey('key').primaryKey(),
  value: jsonb('value'),
  encryptedSecret: text('encrypted_secret'),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: updatedAt(),
})

export const domainEvents = pgTable('domain_events', {
  id: uuidKey(),
  type: domainEventType('type').notNull(),
  resourceId: uuid('resource_id'),
  occurredAt: instant('occurred_at').notNull().defaultNow(),
}, t => [
  index('domain_events_occurred_idx').on(t.occurredAt.desc()),
])
