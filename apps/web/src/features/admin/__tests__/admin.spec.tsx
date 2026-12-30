import { randomUUID } from 'node:crypto'
import { AuditActionSchema, AuditEventInputSchema, type AiEngineSettingsDto } from '@glim/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import * as viewport from '../../../lib/useMediaQuery.js'
import { auditActionLabel, resourceLabel } from '../../agents/copy.js'
import { ActivityTable, Grants } from '../../agents/Access.js'
import { loadGrants, revokeGrant } from '../../agents/api.js'
import { AdminPage } from '../AdminPage.js'
import { EngineForm } from '../AiEngine.js'
import { LinkContent } from '../Members.js'
import { adminApi, loadAudit, settingsUpdate } from '../api.js'

const now = new Date().toISOString()
const me = { id: 'admin', role: 'ADMIN', name: 'Admin', email: 'admin@example.org',
  createdAt: now, updatedAt: now, status: 'ACTIVE', locale: 'en' }
const user = { ...me, id: 'member', role: 'MEMBER', name: 'Eli', email: 'eli@example.org' }
const disabled: AiEngineSettingsDto = { mode: 'DISABLED', endpoint: null, model: null,
  hasApiKey: false, maxFrames: 9, minConfidence: 0.65 }

function render(child: ReactNode, client = new QueryClient()) {
  vi.stubGlobal('localStorage', { getItem: () => 'en' })
  return renderToStaticMarkup(<LocaleProvider><QueryClientProvider client={client}>
    {child}
  </QueryClientProvider></LocaleProvider>)
}

function mockApi(...responses: unknown[]) {
  const fetcher = vi.fn(async (_path: string, _init: RequestInit) => {
    const result = responses.shift()
    return result === null ? new Response(null, { status: 204 }) : Response.json(result)
  })
  vi.stubGlobal('fetch', fetcher)
  return () => fetcher.mock.calls.map(([path, init]) => [
    init.method, path, init.body ? JSON.parse(String(init.body)) : undefined,
  ])
}

describe('Admin console', () => {
  it('creates one-time invite and reset links with explicit warnings and revokes invitations', async () => {
    const origin = 'https://studio.example.org'
    vi.stubGlobal('window', { location: { origin } })
    const id = randomUUID()
    const calls = mockApi({ invitePath: '/invite/test', expiresAt: now },
      { resetPath: '/reset-password/test', expiresAt: now }, null)
    const input = { role: 'MEMBER', email: user.email } as const
    const invite = render(<LinkContent link={await adminApi.invite(input)} />)
    expect(invite).toContain(origin + '/invite/test')
    expect(invite).toContain('never be shown again')
    expect(invite).toContain('Copy One-time invite link')
    const reset = render(<LinkContent link={await adminApi.reset(user.id)} />)
    expect(reset).toContain(origin + '/reset-password/test')
    expect(reset).not.toContain('/invite/')
    await adminApi.revoke(id)
    expect(calls()).toEqual([
      ['POST', '/api/v1/admin/invites', input],
      ['POST', '/api/v1/admin/users/member/password-reset', undefined],
      ['POST', '/api/v1/admin/invites/' + id + '/revoke', undefined],
    ])
  })

  it('shows only pending invitations, prevents self-disable and changes member roles and status', async () => {
    const invite = { id: randomUUID(), role: 'CURATOR', name: 'Pending user', email: null, createdBy: me.id,
      createdAt: now, expiresAt: '2099-01-01T00:00:00Z', usedAt: null, revokedAt: null, acceptedUserId: null }
    const calls = mockApi({ items: [me, user] }, [invite, { ...invite, name: 'Removed user', revokedAt: now }],
      { ...user, role: 'CURATOR' }, null, null)
    const client = new QueryClient()
    const signal = new AbortController().signal
    client.setQueryData(['admin', 'users'], await adminApi.users(signal))
    client.setQueryData(['admin', 'invites'], await adminApi.invites(signal))
    const html = render(<AdminPage currentUserId={me.id} role="ADMIN" />, client)
    expect(html).toContain('class="admin-layout"')
    expect(html).toContain('class="admin-side-nav"')
    expect(html).toContain('class="admin-body"')
    expect(html).toContain('Pending user')
    expect(html).not.toContain('Removed user')
    expect(html).toContain('Role · Eli')
    expect(html.match(/class="select-wrap sm"/g)).toHaveLength(2)
    expect(html).toContain('btn primary form')
    expect(html.match(/<button[^>]*disabled=""[^>]*>Disable<\/button>/g)).toHaveLength(1)
    expect((await adminApi.role(user.id, 'CURATOR')).role).toBe('CURATOR')
    await adminApi.status(user.id, 'disable')
    await adminApi.status(user.id, 'enable')
    expect(calls().slice(2)).toEqual([
      ['PATCH', '/api/v1/admin/users/member/role', { role: 'CURATOR' }],
      ['POST', '/api/v1/admin/users/member/disable', undefined],
      ['POST', '/api/v1/admin/users/member/enable', undefined],
    ])
    client.clear()
  })

  it('shows team grant owners and uses the existing grant revocation endpoint', async () => {
    const grant = { id: randomUUID(), userId: user.id, userName: user.name, userEmail: user.email,
      clientId: 'test', clientName: 'Cursor', scopes: ['glim:cite'], allowConfidentialRead: false,
      createdAt: now, expiresAt: null, revokedAt: null, lastUsedAt: null }
    const calls = mockApi({ items: [grant] }, null)
    const client = new QueryClient()
    client.setQueryData(['grants', 'team'], await loadGrants(true, new AbortController().signal))
    const html = render(<Grants team />, client)
    expect(html).toContain(user.email)
    expect(html).toContain('Revoke Cursor')
    await revokeGrant(grant.id)
    expect(calls()).toEqual([
      ['GET', '/api/v1/admin/grants', undefined],
      ['POST', '/api/v1/agent-grants/' + grant.id + '/revoke', undefined],
    ])
    client.clear()
  })

  it('retains audit filters across cursors and excludes untrusted details from query data', async () => {
    const cursor = now + '|' + randomUUID()
    const event = { id: randomUUID(), createdAt: now, actorUserId: user.id, actorName: user.name, actorEmail: user.email, requestId: 'req', action: 'MCP_TOOL_CALL',
      outcome: 'DENIED', actorType: 'mcp', tool: 'get_asset', resourceType: 'ASSET', resourceId: 'A-1',
      details: { itemCount: 3, password: 'hidden-value', nested: { extra: '/invite/test' } } }
    const calls = mockApi({ items: [event], nextCursor: cursor }, { items: [], nextCursor: null })
    const filters = { action: 'MCP_TOOL_CALL', outcome: 'DENIED' } as const
    const signal = new AbortController().signal
    const page = await loadAudit(filters, null, signal)
    const html = render(<ActivityTable rows={page.items} audit />)
    expect(html).toContain('get_asset')
    expect(html).toContain('itemCount · 3')
    expect(html).toContain('Called MCP tool')
    expect(html).toContain('title="MCP_TOOL_CALL"')
    expect(html).toContain(user.name)
    expect(html).toContain(user.email)
    expect(html).toContain('audit-details')
    expect(html).toContain('<table')
    const compact = vi.spyOn(viewport, 'useMediaQuery').mockReturnValue(true)
    try {
      const cards = render(<ActivityTable rows={page.items} audit />)
      expect(cards).toContain('class="activity-list"')
      expect(cards).toContain('Called MCP tool')
      expect(cards).toContain('data-tone="DENIED"')
      expect(cards).toContain(user.name)
      expect(cards).toContain('itemCount · 3')
      expect(cards).not.toMatch(/<table|hidden-value/)
    } finally {
      compact.mockRestore()
    }
    expect(html).toContain('[REDACTED]')
    expect(JSON.stringify(page)).not.toMatch(/hidden-value|\/invite\//)
    await loadAudit(filters, page.nextCursor, signal)
    const base = '/api/v1/admin/audit?limit=30&action=MCP_TOOL_CALL&outcome=DENIED'
    expect(calls().map(row => row[1])).toEqual([base, base + '&cursor=' + encodeURIComponent(cursor)])
  })

  it('switches AI off and on, keeps the key write-only, and returns both backfill counts', async () => {
    const cloud = { ...disabled, mode: 'CLOUD_API', endpoint: 'https://model.example.org/v1',
      model: 'model', hasApiKey: true } as const
    const counts = { queuedCount: 6, skippedConfidentialCount: 2 }
    const calls = mockApi(disabled, cloud, counts, disabled)
    const off = render(<EngineForm settings={await adminApi.ai(new AbortController().signal)} />)
    expect(off).not.toContain('name="apiKey"')
    expect(off).toContain('Enable AI before running backfill.')
    expect(off).toContain('data-disabled-mode="true"')
    expect(off).toMatch(/<button[^>]*disabled=""[^>]*>Run backfill/)
    const data = new FormData()
    for (const name of ['endpoint', 'model', 'maxFrames', 'minConfidence'] as const) data.set(name, String(cloud[name]))
    expect(settingsUpdate('CLOUD_API', data)).not.toHaveProperty('apiKey')
    data.set('apiKey', 'test-value')
    const update = settingsUpdate('CLOUD_API', data)
    expect(update.apiKey).toBe('test-value')
    const on = render(<EngineForm settings={await adminApi.updateAi(update)} />)
    expect(on).toContain('Key configured')
    expect(on).toContain('type="password"')
    expect(on).not.toContain('test-value')
    expect(await adminApi.backfill()).toEqual(counts)
    data.set('clearKey', 'on')
    expect(settingsUpdate('SELF_HOSTED', data).apiKey).toBeNull()
    expect((await adminApi.updateAi(settingsUpdate('DISABLED', data))).mode).toBe('DISABLED')
    expect(calls().slice(1)).toEqual([
      ['PUT', '/api/v1/admin/ai', update],
      ['POST', '/api/v1/admin/ai/backfill', {}],
      ['PUT', '/api/v1/admin/ai', { mode: 'DISABLED' }],
    ])
    data.set('maxFrames', '17')
    expect(() => settingsUpdate('CLOUD_API', data)).toThrow()
    data.set('maxFrames', '16')
    data.set('minConfidence', '0.01')
    expect(() => settingsUpdate('CLOUD_API', data)).toThrow()
  })
})

it('mounts only the proposal queue for curators and sends decisions outside admin routes', async () => {
  const id = randomUUID()
  const domainId = randomUUID()
  const proposal = { id, domainId, code: 'T-123', status: 'PROPOSED', nameZh: '缓推', nameEn: 'Slow push',
    summaryZh: '向前', summaryEn: 'Move forward', demoAssetId: null, mergedIntoId: null,
    promptSnippetZh: '', promptSnippetEn: '', implementationGuideZh: '', implementationGuideEn: '',
    aliasesZh: [], aliasesEn: [], rhythmTags: [] }
  const calls = mockApi({ items: [proposal] }, null, null)
  const client = new QueryClient()
  client.setQueryData(['taxonomy', 'proposals'], await adminApi.proposals(new AbortController().signal))
  client.setQueryData(['taxonomy'], { domains: [{ id: domainId, nameEn: 'Camera', nameZh: '运镜' }] })
  const html = render(<AdminPage currentUserId={user.id} role="CURATOR" />, client)
  for (const text of ['Taxonomy', 'T-123', 'Camera', '缓推', 'Slow push', 'Move forward', 'Approve', 'Reject']) {
    expect(html).toContain(text)
  }
  expect(html).not.toMatch(/Members|Agent grants|Audit log|AI engine/)
  expect(client.getQueryCache().findAll({ queryKey: ['admin'] })).toHaveLength(0)
  expect(render(<AdminPage currentUserId={user.id} role="MEMBER" />, client)).toBe('')
  await adminApi.decide({ id, action: 'approve' })
  await adminApi.decide({ id, action: 'reject' })
  expect(calls().map(call => call.slice(0, 2))).toEqual([
    ['GET', '/api/v1/techniques/proposals'], ['POST', '/api/v1/techniques/' + id + '/approve'],
    ['POST', '/api/v1/techniques/' + id + '/reject'],
  ])
  client.clear()
})

it('labels every contracted audit action and resource in both languages', () => {
  for (const action of AuditActionSchema.options) {
    expect(auditActionLabel(action, 'zh-CN')).toMatch(/[一-龥]/)
    expect(auditActionLabel(action, 'en')).not.toBe(action)
  }
  for (const resource of AuditEventInputSchema.shape.resourceType.unwrap().options) {
    expect(resourceLabel(resource, 'zh-CN')).toMatch(/[一-龥]/)
    expect(resourceLabel(resource, 'en')).not.toBe(resource)
  }
})

it('tests unsaved AI form values, omitting an empty or cleared key and accepting sanitized failures', async () => {
  const ok = { ok: true, latencyMs: 180, status: 200 }
  const failed = { ok: false, latencyMs: 500, errorCode: 'TIMEOUT' }
  const calls = mockApi(ok, failed, ok)
  const form = new FormData()
  const input = { endpoint: 'https://api.example.org', mode: 'CLOUD_API', model: 'vision' } as const
  form.set('endpoint', input.endpoint)
  form.set('model', input.model)
  expect(await adminApi.testConnection(input.mode, form)).toEqual(ok)
  form.set('apiKey', 'typed')
  expect(await adminApi.testConnection(input.mode, form)).toEqual(failed)
  form.set('clearKey', 'on')
  await adminApi.testConnection(input.mode, form)
  expect(calls()).toEqual([input, { ...input, apiKey: 'typed' }, input].map(body => ['POST', '/api/v1/admin/ai/test', body]))
})
