import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { ClientRequest, IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { readFile } from 'node:fs/promises'
import { runAssetAiTagging } from '@glim/ai'
import {
  AiEngineSettingsDtoSchema, AuditLogDtoSchema, InstanceSettingsDtoSchema, UserDtoSchema, type WebActorContext,
} from '@glim/contracts'
import { auditService } from '@glim/core/audit'
import {
  agentGrants, annotations, assets, auditLogs, createDb, domainEvents, domains, spaces, systemSettings, techniques, users,
  type GlimDb,
} from '@glim/db'
import { eq } from 'drizzle-orm'
import type { PgBoss } from 'pg-boss'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createApp, type ApiApp, type ApiDeps } from '../../app.js'
import { newToken } from '../../auth/common.js'
import * as middleware from '../../auth/middleware.js'
import { bootstrapAdmin } from '../../cli/bootstrap-admin.js'
import { loadConfig } from '../../config.js'
import { registerAdminRoutes } from '../admin.js'
import { registerBusinessRoutes } from '../index.js'

vi.mock('node:https', async importOriginal => ({
  ...await importOriginal<typeof import('node:https')>(), request: vi.fn(),
}))

const config = {
  appOrigin: 'https://glim.example.org', authSecret: newToken(), masterEncryptionKey: newToken(),
  sandboxOrigin: 'https://sandbox.example.net', storageDriver: 's3' as const,
}
const member: WebActorContext = { type: 'web', userId: 'member', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [] }
const routes = [
  ['GET', 'users'], ['GET', 'audit'], ['GET', 'grants'], ['PATCH', 'users/member/role'],
  ['GET', 'ai'], ['PUT', 'ai'], ['POST', 'ai/test'], ['POST', 'ai/backfill'],
] as const
const makeRequest = (app: ApiApp, cookie: string, path: string, method = 'GET', data?: unknown) =>
  app.request('/api/v1/' + path, {
    method, headers: { origin: config.appOrigin, cookie, 'content-type': 'application/json' },
    ...(data !== undefined && { body: JSON.stringify(data) }),
  })

describe('admin route boundaries', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('rejects a non-admin before parsing any admin request or accessing a table', async () => {
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue(member)
    const app = createApp({ db: {} as GlimDb, config, registerRoutes: registerBusinessRoutes })
    for (const [method, tail] of routes) {
      const response = await makeRequest(app, '', 'admin/' + tail, method)
      expect(response.status, tail).toBe(403)
      expect(await response.json()).toMatchObject({ code: 'INSUFFICIENT_ROLE' })
    }
  })

  it('validates AI tests before egress, enforces CSRF and returns only sanitized probe results', async () => {
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue({ ...member, role: 'ADMIN' })
    const env = { APP_ORIGIN: config.appOrigin, AUTH_SECRET: config.authSecret }
    expect(loadConfig(env).selfHostedAllowedHosts).toEqual([])
    const runtime = loadConfig({ ...env, AI_SELF_HOSTED_ALLOWED_HOSTS: ' Ollama.Internal, ,127.0.0.1:443 ' })
    expect(runtime.selfHostedAllowedHosts).toEqual(['ollama.internal', '127.0.0.1:443'])
    const app = createApp({ db: {} as GlimDb, config: runtime, registerRoutes: registerAdminRoutes })
    const apiKey = newToken()
    const probe = (endpoint: string, mode = 'CLOUD_API') => makeRequest(app, '', 'admin/ai/test', 'POST',
      { mode, endpoint, model: 'vision', apiKey })
    const path = '/api/v1/admin/ai/test'
    expect((await app.request(path, { method: 'POST' })).status).toBe(403)
    expect((await app.request(path, { method: 'POST', headers: { origin: 'https://other.example.org' } })).status).toBe(403)
    for (const [endpoint, mode] of [['http://1.1.1.1', 'CLOUD_API'], ['https://127.0.0.1', 'CLOUD_API'],
      ['http://169.254.169.254', 'SELF_HOSTED']] as const) {
      const res = await probe(endpoint, mode)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body).toMatchObject({ code: 'SSRF_BLOCKED' })
      expect(JSON.stringify(body)).not.toContain(apiKey)
    }
    expect(httpsRequest).not.toHaveBeenCalled()
    const endpoint = 'https://1.1.1.1/v1/'
    for (const [target, mode] of [[endpoint, 'CLOUD_API'], ['https://127.0.0.1/v1', 'SELF_HOSTED']] as const) {
      vi.mocked(httpsRequest).mockImplementationOnce((_url, _options, done?: (msg: IncomingMessage) => void) =>
        Object.assign(new EventEmitter(), { end() {
          done!({ statusCode: 200, destroy() {} } as IncomingMessage)
        } }) as unknown as ClientRequest)
      const ok = await probe(target, mode)
      expect(ok.status).toBe(200)
      expect(ok.headers.get('cache-control')).toBe('private, no-store')
      expect(await ok.json()).toEqual({ ok: true, status: 200, latencyMs: expect.any(Number) })
    }
    vi.mocked(httpsRequest).mockImplementationOnce(() => { throw new Error('Authorization: Bearer ' + apiKey) })
    const failure = await probe(endpoint)
    expect(await failure.json()).toEqual({ ok: false, errorCode: 'AI_PROVIDER_ERROR', latencyMs: expect.any(Number) })
  })

  function lockedDb(caller: Pick<WebActorContext, 'role' | 'status'> | undefined) {
    const rows = caller ? [{ ...caller, id: member.userId }] : []
    const lock = vi.fn(() => rows)
    const query = { from: () => query, where: () => query, orderBy: () => query, for: lock }
    const write = vi.fn()
    const db = {
      transaction: (fn: (tx: unknown) => unknown) => fn(db), execute: async () => [],
      select: () => ({ from: (table: unknown) => table === users ? query : { where: () => [] } }),
      insert: write, update: write, delete: write,
    } as unknown as GlimDb
    return { db, lock, write }
  }

  it.each([
    [{ role: 'ADMIN', status: 'DISABLED' }, 403, 'FORBIDDEN'],
    [{ role: 'MEMBER', status: 'ACTIVE' }, 403, 'FORBIDDEN'],
    [undefined, 401, 'UNAUTHORIZED'],
  ] as const)('rejects a stale admin identity after locking the current caller (%j)', async (caller, status, code) => {
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue({ ...member, role: 'ADMIN' })
    const { db, lock, write } = lockedDb(caller)
    const app = createApp({ db, auth: {} as ApiDeps['auth'], config, registerRoutes: registerBusinessRoutes })
    for (const [method, path, input] of [
      ['POST', 'invites', { role: 'MEMBER' }],
      ['POST', 'invites/' + randomUUID() + '/revoke', {}],
      ['POST', 'users/target/password-reset', {}],
      ['POST', 'users/target/disable', {}],
      ['POST', 'users/target/enable', {}],
      ['PATCH', 'users/target/role', { role: 'ADMIN' }],
      ['POST', 'ai/backfill', {}],
      ['PUT', 'ai', { mode: 'DISABLED' }],
    ] as const) {
      const response = await makeRequest(app, 'session=test', 'admin/' + path, method, input)
      expect(response.status, path).toBe(status)
      expect(await response.json()).toMatchObject({ code })
      expect(lock).toHaveBeenCalledWith('update')
      lock.mockClear()
    }
    expect(write).not.toHaveBeenCalled()
  })

  it('keeps the last active admin and never substitutes the auth secret for a missing encryption key', async () => {
    const admin = { ...member, role: 'ADMIN' } as const
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue(admin)
    const { db, write } = lockedDb(admin)
    const app = createApp({ db, auth: {} as ApiDeps['auth'], config: { ...config, masterEncryptionKey: undefined },
      registerRoutes: registerBusinessRoutes })
    for (const [path, method, input] of [
      ['users/member/disable', 'POST', {}], ['users/member/role', 'PATCH', { role: 'CURATOR' }],
    ] as const) {
      const response = await makeRequest(app, 'session=test', 'admin/' + path, method, input)
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ code: 'CONFLICT' })
    }
    const response = await makeRequest(app, 'session=test', 'admin/ai', 'PUT', {
      mode: 'SELF_HOSTED', endpoint: 'http://localhost:11434/v1', apiKey: newToken(),
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_ERROR' })
    expect(write).not.toHaveBeenCalled()
  })

  it('keeps the internal MCP denial reason out of the user activity feed', async () => {
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue(member)
    const log = { id: randomUUID(), createdAt: new Date(), actorType: 'mcp', actorUserId: member.userId,
      action: 'MCP_TOOL_CALL', outcome: 'DENIED', tool: 'record_citation', requestId: randomUUID(),
      errorCode: 'CONFIDENTIAL_BLOCKED', details: { publicCode: 'NOT_FOUND' } }
    const query = { from: () => query, where: () => query, orderBy: () => query, limit: () => [log] }
    const db = { select: () => query } as unknown as GlimDb
    const app = createApp({ db, config, registerRoutes: registerAdminRoutes })
    const response = await makeRequest(app, 'session=test', 'agents/activity')
    expect(await response.json()).toEqual({ items: [{ ...log, createdAt: log.createdAt.toISOString(),
      errorCode: 'NOT_FOUND', details: undefined }] })
  })

  it('applies the actor-scoped activity predicate and joins profile fields only on admin audit reads', async () => {
    const offline = createDb('postgresql://localhost/test')
    const resolve = vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue(member)
    const queries: Array<{ text: string; params: unknown[] }> = []
    const now = new Date().toISOString()
    const log = [randomUUID(), 'test', 'GRANT_CREATE', 'SUCCESS', 'web', member.userId,
      null, null, null, null, null, null, now]
    offline.$client.query = (async ({ text }: { text: string }, params: unknown[]) => {
      queries.push({ text, params })
      return { rows: text.includes('left join') ? [[...log, now, 'Contributor', 'u@example.org']] : [log] }
    }) as unknown as typeof offline.$client.query
    try {
      const app = createApp({ db: offline, config, auth: {} as ApiDeps['auth'], registerRoutes: registerAdminRoutes })
      const activity = await makeRequest(app, '', 'agents/activity?actorUserId=another')
      expect(await activity.json()).toMatchObject({ items: [{ action: 'GRANT_CREATE' }] })
      const [first] = queries
      expect(first!.text).toContain('"audit_logs"."actor_user_id" = $1 and ("audit_logs"."actor_type" = $2 or "audit_logs"."action" in')
      expect(first!.params).toEqual([member.userId, 'mcp', 'GRANT_CREATE', 'GRANT_REVOKE', 30])
      expect(first!.text).not.toContain('join "users"')
      resolve.mockResolvedValue({ ...member, role: 'ADMIN' })
      const admin = await makeRequest(app, '', 'admin/audit')
      expect(await admin.json()).toMatchObject({ items: [{ actorName: 'Contributor', actorEmail: 'u@example.org' }] })
      expect(queries[1]!.text).toContain('left join "users" on "audit_logs"."actor_user_id" = "users"."id"')
    } finally { await offline.$client.end() }
  })

  it('uses safe empty-instance defaults and rejects cross-origin requests and invalid pagination', async () => {
    const actor = vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue(member)
    const db = { select: () => ({ from: () => ({ where: () => [] }) }) } as unknown as GlimDb
    const app = createApp({ db, config, registerRoutes: registerAdminRoutes })
    for (const path of ['settings/instance', 'agents/activity']) {
      const denied = await app.request('/api/v1/' + path, { headers: { origin: 'https://foreign.example.org' } })
      expect(denied.status).toBe(403)
      expect(denied.headers.get('cache-control')).toContain('no-store')
    }
    const response = await makeRequest(app, '', 'settings/instance')
    expect(InstanceSettingsDtoSchema.parse(await response.json())).toMatchObject({
      appName: 'Glim', defaultLocale: 'zh-CN', storageDriver: 's3', sandboxEnabled: true,
      webhookEnabled: false, webhookProvider: null, aiEngine: { mode: 'DISABLED', hasApiKey: false },
    })
    actor.mockResolvedValue({ ...member, role: 'ADMIN' })
    for (const path of ['admin/audit?limit=101', 'admin/audit?cursor=oops', 'agents/activity?limit=0']) {
      expect((await makeRequest(app, '', path)).status).toBe(400)
    }
    expect((await makeRequest(app, '', 'admin/ai/backfill', 'POST', { limit: 201 })).status).toBe(400)
  })
})

describe.skipIf(!process.env.DATABASE_URL)('admin and self-service routes with PG17 and Better Auth', () => {
  const schema = 'glim_admin_' + randomUUID().replaceAll('-', '')
  const send = vi.fn(async (_queue: string, _payload: unknown, _options: unknown) => randomUUID())
  const boss = { send } as unknown as PgBoss
  let db: ReturnType<typeof createDb>
  let app: ApiApp
  let admin: { id: string; cookie: string }
  let other: typeof admin
  const request = (path: string, method = 'GET', data?: unknown) => makeRequest(app, admin.cookie, 'admin/' + path, method, data)
  async function accept(link: string, email: string) {
    const response = await makeRequest(app, '', 'auth/accept-invite', 'POST', {
      email, token: link.split('/').pop(), name: 'Contributor', password: newToken(),
    })
    expect(response.status).toBe(200)
    return { id: UserDtoSchema.parse(await response.json()).id, cookie: response.headers.getSetCookie()[0]!.split(';')[0]! }
  }

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!)
    url.searchParams.set('options', `-c search_path=${schema},public`)
    db = createDb(url.toString())
    await db.$client.query(`CREATE SCHEMA "${schema}"`)
    expect((await db.$client.query('select current_schema() as name')).rows[0].name).toBe(schema)
    const migrations = new URL('../../../../../packages/db/drizzle/', import.meta.url)
    const journal = JSON.parse(await readFile(new URL('meta/_journal.json', migrations), 'utf8'))
    for (const { tag } of journal.entries) {
      const migration = await readFile(new URL(`${tag}.sql`, migrations), 'utf8')
      await db.$client.query(migration.replaceAll('"public".', `"${schema}".`))
    }
    app = createApp({ db, config, registerRoutes: (app, deps) => registerBusinessRoutes(app, deps, { boss }) })
    const email = randomUUID() + '@example.org'
    admin = await accept(await bootstrapAdmin(db, config.appOrigin, email), email)
    const address = randomUUID() + '@example.org'
    const invited = await request('invites', 'POST', { role: 'MEMBER', email: address })
    other = await accept(z.object({ invitePath: z.string() }).parse(await invited.json()).invitePath, address)
  }, 30_000)

  afterAll(async () => {
    if (db) {
      try { await db.$client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`) }
      finally { await db.$client.end() }
    }
  })

  it('guards the last admin, audits role changes, and exposes only safe user and grant DTOs', async () => {
    expect((await makeRequest(app, other.cookie, 'admin/users')).status).toBe(403)
    const disable = await request('users/' + admin.id + '/disable', 'POST')
    expect(disable.status).toBe(409)
    expect(await disable.json()).toMatchObject({ code: 'CONFLICT' })
    const denied = await request('users/' + admin.id + '/role', 'PATCH', { role: 'MEMBER' })
    expect(denied.status).toBe(409)
    expect(await denied.json()).toMatchObject({ code: 'CONFLICT' })
    const changed = await request('users/' + other.id + '/role', 'PATCH', { role: 'CURATOR' })
    expect(UserDtoSchema.parse(await changed.json()).role).toBe('CURATOR')
    const list = z.object({ items: z.array(UserDtoSchema) }).parse(await (await request('users')).json())
    expect(list.items.map(row => row.id)).toEqual([other.id, admin.id])
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'USER_ROLE_CHANGE'))).toHaveLength(1)
    expect(await db.select().from(domainEvents).where(eq(domainEvents.type, 'USER_CHANGED'))).toHaveLength(1)
    await db.insert(agentGrants).values({ userId: other.id, clientId: 'editor', clientName: 'Editor', scopes: ['glim:read'] })
    const grants = await (await request('grants')).json()
    expect(grants).toMatchObject({ items: [{ userId: other.id, userEmail: list.items[0]!.email, userName: 'Contributor' }] })
    expect(JSON.stringify(grants)).not.toContain('revokeReason')
  })

  it('shares only key presence, rejects disabled backfill and queues only eligible, unannotated public media', async () => {
    const disabled = await request('ai/backfill', 'POST')
    expect(disabled.status).toBe(400)
    expect(await disabled.json()).toMatchObject({ code: 'AI_ENGINE_DISABLED' })
    expect(send).not.toHaveBeenCalled()
    const key = newToken()
    const updated = await request('ai', 'PUT', { mode: 'SELF_HOSTED', endpoint: 'http://localhost:11434/v1',
      model: 'vision', apiKey: key })
    const dto = AiEngineSettingsDtoSchema.parse(await updated.json())
    expect(dto.hasApiKey).toBe(true)
    const [stored] = await db.select().from(systemSettings).where(eq(systemSettings.key, 'AI_ENGINE_API_KEY'))
    expect(stored?.value).toEqual({ endpoint: 'http://localhost:11434/v1' })
    expect(stored?.encryptedSecret).toMatch(/^v1:/)
    expect(await (await request('ai')).json()).toEqual(dto)
    const instance = await makeRequest(app, other.cookie, 'settings/instance')
    expect(InstanceSettingsDtoSchema.parse(await instance.json()).aiEngine).toEqual(dto)
    const logs = await db.select().from(auditLogs)
    const visible = JSON.stringify([logs, dto])
    expect(visible).not.toContain(key)
    expect(visible).not.toContain(stored!.encryptedSecret!)
    expect(logs.some(row => row.action === 'AI_SETTINGS_UPDATE')).toBe(true)
    expect((await request('ai', 'PUT', { mode: 'CLOUD_API' })).status).toBe(400)
    const base = { ownerId: admin.id, mediaType: 'IMAGE' as const, processState: 'READY' as const }
    const id = randomUUID()
    const annotated = randomUUID()
    const project = randomUUID()
    await db.insert(spaces).values({ id: project, slug: 'embargo', name: 'Project', type: 'PROJECT_SPACE',
      embargoUntil: new Date(Date.now() + 86_400_000) })
    await db.insert(assets).values([
      { ...base, code: 'A-1', id }, { ...base, code: 'A-2', licenseType: 'CONFIDENTIAL' },
      { ...base, code: 'A-3', spaceType: 'PERSONAL_DRAFT' }, { ...base, code: 'A-4', processState: 'PENDING' },
      { ...base, code: 'A-5', id: annotated },
      { ...base, code: 'A-6', spaceType: 'PROJECT_SPACE', spaceId: project },
    ])
    const domainId = randomUUID()
    const techniqueId = randomUUID()
    await db.insert(domains).values({ id: domainId, slug: 'lighting', nameZh: '光线', nameEn: 'Lighting' })
    await db.insert(techniques).values({ id: techniqueId, domainId, code: 'T-1', nameZh: '边缘光', nameEn: 'Rim' })
    await db.insert(annotations).values({ assetId: annotated, techniqueId })
    const counts = { queuedCount: 1, skippedConfidentialCount: 2 }
    expect(await (await request('ai/backfill', 'POST')).json()).toEqual(counts)
    expect(send).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledWith('ai-tag', expect.objectContaining({ assetId: id, version: 1 }),
      expect.objectContaining({ db: { executeSql: expect.any(Function) } }))
    const [audit] = await db.select().from(auditLogs).where(eq(auditLogs.action, 'AI_BACKFILL'))
    expect(audit?.details).toEqual(counts)
    // Simulate the claimed backfill job with the provider offline. Concurrent edits
    // use the pool, outside the tagger's write transaction.
    const tag = (flip: boolean) => runAssetAiTagging(db, id, 1, {
      masterKey: config.masterEncryptionKey, prepareGrid: async () => Buffer.from('grid'),
      generateFn: async () => {
        if (flip) await db.update(assets).set({ licenseType: 'CONFIDENTIAL' }).where(eq(assets.id, id))
        return [{ techniqueId, scopeType: 'WHOLE', startMs: null, endMs: null, note: null, confidence: 0.8 }]
      },
    })
    expect(await tag(true)).toEqual({ written: 0, reason: 'CONFIDENTIAL_BLOCKED' })
    expect(await db.select().from(annotations).where(eq(annotations.assetId, id))).toHaveLength(0)
    await db.update(assets).set({ licenseType: 'COMMERCIAL' }).where(eq(assets.id, id))
    expect((await tag(false)).written).toBe(1)
    const [indexed] = await db.select().from(assets).where(eq(assets.id, id))
    expect(indexed?.searchTokens).toContain('边缘')
    expect(indexed?.searchVector).toContain('rim')
    expect((await tag(false)).written).toBe(0)
    expect(await db.select().from(annotations).where(eq(annotations.assetId, id))).toMatchObject([{ state: 'AI' }])
    expect(await (await request('ai', 'PUT', { apiKey: null })).json()).toMatchObject({ hasApiKey: false })
  })

  it('isolates activity by actor and action and pages filtered audit logs without duplicates', async () => {
    for (const [actorUserId, actorType, action] of [
      [admin.id, 'mcp', 'MCP_TOOL_CALL'], [other.id, 'web', 'CITATION_RECORD'],
      [other.id, 'web', 'MEDIA_READ'], [other.id, 'web', 'PROMPT_COMPILE'],
      [other.id, 'web', 'GRANT_CREATE'], [other.id, 'web', 'GRANT_REVOKE'],
      [other.id, 'mcp', 'CITATION_RECORD'], [other.id, 'mcp', 'PROMPT_COMPILE'],
    ] as const) {
      await auditService.record(db, { requestId: randomUUID(), actorType, actorUserId, action, outcome: 'SUCCESS' })
    }
    const activity = await makeRequest(app, other.cookie, 'agents/activity?actorUserId=' + admin.id)
    const { items } = z.object({ items: AuditLogDtoSchema.array() }).parse(await activity.json())
    expect(items.map(i => i.action).sort()).toEqual(['CITATION_RECORD', 'GRANT_CREATE', 'GRANT_REVOKE', 'PROMPT_COMPILE'])
    expect(items.every(i => i.actorUserId === other.id && !i.actorEmail &&
      (i.actorType === 'mcp' || i.action.startsWith('GRANT_')))).toBe(true)
    const query = 'audit?limit=1&action=CITATION_RECORD&outcome=SUCCESS&actorUserId=' + other.id
    const page = z.object({ items: AuditLogDtoSchema.array(), nextCursor: z.string().nullable() })
    const first = page.parse(await (await request(query)).json())
    expect(first.nextCursor).toBeTruthy()
    const second = page.parse(await (await request(query + '&cursor=' + encodeURIComponent(first.nextCursor!))).json())
    expect(second.nextCursor).toBeNull()
    const [profile] = await db.select().from(users).where(eq(users.id, other.id))
    const logs = [...first.items, ...second.items]
    expect(logs[0]?.id).not.toBe(logs[1]?.id)
    expect(logs.map(row => row.actorType).sort()).toEqual(['mcp', 'web'])
    for (const log of logs) expect(log).toMatchObject({ actorName: 'Contributor', actorEmail: profile!.email })
    await auditService.record(db, { requestId: randomUUID(), actorType: 'system', action: 'AI_INFERENCE', outcome: 'SUCCESS' })
    const system = page.parse(await (await request('audit?action=AI_INFERENCE')).json())
    expect(system.items[0]).toMatchObject({ actorName: null, actorEmail: null })
  })

  it.each(['demoted', 'disabled'])('rechecks all writes when the admin is %s after session resolution', async state => {
    const resolveActor = middleware.resolveWebActor
    const requests = [
      ['POST', 'invites', { role: 'MEMBER' }], ['POST', 'users/' + other.id + '/password-reset', {}],
      ['POST', 'users/' + other.id + '/disable', {}], ['PATCH', 'users/' + other.id + '/role', { role: 'MEMBER' }],
      ['POST', 'ai/backfill', {}], ['PUT', 'ai', { mode: 'DISABLED' }],
    ] as const
    let resume!: () => void
    const paused = new Promise<void>(resolve => { resume = resolve })
    let arrived = 0
    const resolve = vi.spyOn(middleware, 'resolveWebActor').mockImplementation(async (c, deps) => {
      const actor = await resolveActor(c, deps)
      arrived++
      await paused
      return actor
    })
    const pending = Promise.all(requests.map(([method, path, body]) => request(path, method, body)))
    try {
      await vi.waitFor(() => expect(arrived).toBe(requests.length), { timeout: 5000 })
      await db.update(users).set(state === 'demoted' ? { role: 'MEMBER' } :
        { status: 'DISABLED', disabledAt: new Date() }).where(eq(users.id, admin.id))
      const before = await db.select().from(auditLogs)
      resume()
      for (const response of await pending) {
        expect(response.status).toBe(403)
        expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' })
      }
      expect(await db.select().from(auditLogs)).toHaveLength(before.length)
    } finally {
      resolve.mockRestore()
      resume()
      await db.update(users).set({ role: 'ADMIN', status: 'ACTIVE', disabledAt: null }).where(eq(users.id, admin.id))
    }
  })

  it('serializes competing demotions so one active admin remains', async () => {
    expect((await request('users/' + other.id + '/role', 'PATCH', { role: 'ADMIN' })).status).toBe(200)
    const results = await Promise.all([admin, other].map(user =>
      makeRequest(app, user.cookie, 'admin/users/' + user.id + '/role', 'PATCH', { role: 'MEMBER' })))
    expect(results.map(r => r.status).sort()).toEqual([200, 409])
  })

  it('permits cold-start recovery with only disabled admins', async () => {
    await db.update(users).set({ status: 'DISABLED', disabledAt: new Date() }).where(eq(users.role, 'ADMIN'))
    const address = randomUUID() + '@example.org'
    const link = await bootstrapAdmin(db, config.appOrigin, address)
    const recovered = await accept(link, address)
    expect((await makeRequest(app, recovered.cookie, 'admin/users')).status).toBe(200)
    await expect(bootstrapAdmin(db, config.appOrigin, randomUUID() + '@example.org'))
      .rejects.toMatchObject({ code: 'CONFLICT' })
  })
})
