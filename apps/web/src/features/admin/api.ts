import {
  ProposedTechniquesResponseSchema, TestAiEngineConnectionRequestSchema, TestAiEngineConnectionResponseSchema,
  AiEngineSettingsDtoSchema, CreateInviteRequestSchema, CreateInviteResponseSchema,
  CreatePasswordResetResponseSchema, UpdateAiEngineSettingsRequestSchema, UserDtoSchema, UserInviteDtoSchema,
  type AiEngineMode, type AuditAction, type AuditOutcome, type CreateInviteRequest,
  type UpdateAiEngineSettingsRequest, type UserRole,
} from '@glim/contracts'
import { auditRows } from '../agents/api.js'
import { request } from '../capture/api.js'

const userPath = (id: string) => '/admin/users/' + encodeURIComponent(id)
export type AuditFilters = { action: AuditAction | ''; outcome: AuditOutcome | '' }

export async function loadAudit(filters: AuditFilters, cursor: string | null, signal: AbortSignal) {
  const params = new URLSearchParams({ limit: '30' })
  if (filters.action) params.set('action', filters.action)
  if (filters.outcome) params.set('outcome', filters.outcome)
  if (cursor) params.set('cursor', cursor)
  const result = await request('/admin/audit?' + params, 'GET', undefined, signal) as {
    items: unknown; nextCursor: string | null
  }
  if (result.nextCursor !== null && typeof result.nextCursor !== 'string') throw new Error('INVALID_CURSOR')
  return { items: auditRows(result.items), nextCursor: result.nextCursor }
}

export function settingsUpdate(mode: AiEngineMode, data: FormData): UpdateAiEngineSettingsRequest {
  if (mode === 'DISABLED') return { mode }
  const apiKey = String(data.get('apiKey') ?? '').trim()
  const maxFrames = Number(data.get('maxFrames'))
  const minConfidence = Number(data.get('minConfidence'))
  if (maxFrames > 16 || minConfidence < 0.1) throw new Error('INVALID_SETTINGS')
  const settings = UpdateAiEngineSettingsRequestSchema.safeParse({
    mode, endpoint: data.get('endpoint'), model: data.get('model'), maxFrames, minConfidence,
    ...(data.has('clearKey') ? { apiKey: null } : apiKey ? { apiKey } : {}),
  })
  if (!settings.success) throw new Error('INVALID_SETTINGS')
  return settings.data
}

export const adminApi = {
  proposals: async (signal: AbortSignal) =>
    ProposedTechniquesResponseSchema.parse(await request('/techniques/proposals', 'GET', undefined, signal)),
  decide: ({ id, action }: { id: string; action: 'approve' | 'reject' }) =>
    request('/techniques/' + encodeURIComponent(id) + '/' + action, 'POST', {}),
  testConnection: async (mode: Exclude<AiEngineMode, 'DISABLED'>, data: FormData) => {
    const apiKey = String(data.get('apiKey') ?? '').trim()
    const input = TestAiEngineConnectionRequestSchema.safeParse({
      mode, endpoint: String(data.get('endpoint') ?? '').trim(), model: String(data.get('model') ?? '').trim(),
      ...(apiKey && !data.has('clearKey') ? { apiKey } : {}),
    })
    if (!input.success) throw new Error('INVALID_SETTINGS')
    return TestAiEngineConnectionResponseSchema.parse(await request('/admin/ai/test', 'POST', input.data))
  },
  users: async (signal: AbortSignal) => {
    const result = await request('/admin/users', 'GET', undefined, signal) as { items: unknown }
    return UserDtoSchema.array().parse(result.items)
  },
  invites: async (signal: AbortSignal) =>
    UserInviteDtoSchema.array().parse(await request('/admin/invites', 'GET', undefined, signal)),
  invite: async (input: CreateInviteRequest) =>
    CreateInviteResponseSchema.parse(await request('/admin/invites', 'POST', CreateInviteRequestSchema.parse(input))),
  reset: async (id: string) =>
    CreatePasswordResetResponseSchema.parse(await request(userPath(id) + '/password-reset', 'POST')),
  revoke: (id: string) => request('/admin/invites/' + encodeURIComponent(id) + '/revoke', 'POST'),
  role: async (id: string, role: UserRole) =>
    UserDtoSchema.parse(await request(userPath(id) + '/role', 'PATCH', { role })),
  status: (id: string, action: 'enable' | 'disable') => request(userPath(id) + '/' + action, 'POST'),
  ai: async (signal: AbortSignal) =>
    AiEngineSettingsDtoSchema.parse(await request('/admin/ai', 'GET', undefined, signal)),
  updateAi: async (input: UpdateAiEngineSettingsRequest) =>
    AiEngineSettingsDtoSchema.parse(await request('/admin/ai', 'PUT', input)),
  backfill: async () => {
    const response = await request('/admin/ai/backfill', 'POST', {}) as {
      queuedCount: number; skippedConfidentialCount: number
    }
    const { queuedCount, skippedConfidentialCount } = response
    if (![queuedCount, skippedConfidentialCount].every(Number.isSafeInteger)) throw new Error('INVALID_BACKFILL')
    return { queuedCount, skippedConfidentialCount }
  },
}
