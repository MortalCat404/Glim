import {
  AgentGrantDtoSchema, AuditLogDtoSchema, CitationSourceSchema, PromptTargetSchema, UserDtoSchema,
  UserRoleSchema, UserStatusSchema, type AgentGrantDto, type AuditLogDto,
} from '@glim/contracts'
import { request } from '../capture/api.js'

const teamGrant = AgentGrantDtoSchema.extend({
  userName: UserDtoSchema.shape.name, userEmail: UserDtoSchema.shape.email,
})

type Grant = AgentGrantDto & { userName?: string; userEmail?: string }

export async function loadGrants(team: boolean, signal: AbortSignal): Promise<Grant[]> {
  if (!team) return AgentGrantDtoSchema.array().parse(await request('/agent-grants', 'GET', undefined, signal))
  const response = await request('/admin/grants', 'GET', undefined, signal) as { items: unknown }
  return teamGrant.array().parse(response.items)
}

export async function revokeGrant(id: string) {
  await request('/agent-grants/' + encodeURIComponent(id) + '/revoke', 'POST')
}

// Details are already redacted by the API. Only render recognized summary
// fields, never arbitrary strings, nested payloads or unrecognized field names.
function summary(details: AuditLogDto['details']) {
  const safe: NonNullable<AuditLogDto['details']> = {}
  for (const [name, value] of Object.entries(details ?? {})) {
    if (['count', 'queuedCount', 'skippedConfidentialCount', 'itemCount', 'maxFrames', 'minConfidence'].includes(name)
      && typeof value === 'number') safe[name] = value
    else if (['role', 'previousRole', 'newRole'].includes(name) && UserRoleSchema.safeParse(value).success
      || name === 'status' && UserStatusSchema.safeParse(value).success
      || name === 'target' && PromptTargetSchema.safeParse(value).success
      || name === 'source' && CitationSourceSchema.safeParse(value).success
      || ['targetId', 'assetId'].includes(name) && AuditLogDtoSchema.shape.id.safeParse(value).success) safe[name] = value
    else safe['…'] = '[REDACTED]'
  }
  return safe
}

export function auditRows(data: unknown) {
  return AuditLogDtoSchema.array().parse(data).map(row => ({ ...row, details: summary(row.details) }))
}

export async function loadActivity(signal: AbortSignal) {
  const response = await request('/agents/activity?limit=20', 'GET', undefined, signal) as { items: unknown }
  return auditRows(response.items)
}
