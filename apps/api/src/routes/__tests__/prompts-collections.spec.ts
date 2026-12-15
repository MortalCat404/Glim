import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  ApiErrorSchema, AssetTombstoneDtoSchema, CitationDtoSchema, CollectionDtoSchema, CompilePromptResponseSchema,
  McpGetAssetOutputSchema, UserDtoSchema,
} from '@glim/contracts'
import { renderAssetMarkdownSpec } from '@glim/core/prompts'
import {
  agentGrants, annotations, assets, auditLogs, citations, createDb, domainEvents, domains,
  oauthAccessTokens, oauthClients, spaces, techniques, type GlimDb,
} from '@glim/db'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, type ApiApp, type ApiDeps } from '../../app.js'
import { hashToken, newToken } from '../../auth/common.js'
import * as middleware from '../../auth/middleware.js'
import { bootstrapAdmin } from '../../cli/bootstrap-admin.js'
import { registerCollectionRoutes } from '../collections.js'
import { registerPromptRoutes } from '../prompts.js'

const config = { appOrigin: 'https://glim.example.org', authSecret: newToken() }
function registerRoutes(app: ApiApp, deps: ApiDeps) {
  registerPromptRoutes(app, deps)
  registerCollectionRoutes(app, deps)
}
function request(app: ApiApp, path: string, auth: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  return app.request('/api/v1/' + path, {
    headers: { origin: config.appOrigin, 'content-type': 'application/json',
      ...(auth.startsWith('Bearer ') ? { authorization: auth } : { cookie: auth }) },
    method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

describe('reference HTTP boundaries', () => {
  afterEach(() => { vi.restoreAllMocks() })
  it('uses the shared renderer and sends private Markdown only after authorization', async () => {
    const now = new Date()
    const asset = {
      id: randomUUID(), code: 'A-25', ownerId: 'u', status: 'ACTIVE', spaceType: 'TEAM_PUBLIC', spaceId: null,
      licenseType: 'EXTERNAL_INSPIRATION', mediaType: 'IMAGE', title: 'Study', whySaved: 'Shadow',
      sourceUrl: 'https://example.org/pic?signature=private-value', sourceDomain: 'example.org', licenseInfo: null,
      processState: 'READY', processError: null, currentVersion: 1, originalStorageKey: 'private-key',
      width: 360, height: 480, durationMs: null, sha256: null, phash: null, thumbHash: null, dominantColors: [],
      motionCode: null, motionParams: null, motionIdea: null, motionKind: null, useTags: [], styleTags: [],
      completeness: 80, isFeatured: false, citationCount: 0, createdAt: now, updatedAt: now,
    } as const
    const hidden = { ...asset, spaceType: 'PERSONAL_DRAFT', ownerId: 'another' }
    const confidential = { ...asset, licenseType: 'CONFIDENTIAL' as const }
    let current: typeof asset | typeof hidden | typeof confidential = asset
    const base = { from: () => base, leftJoin: () => base, where: () => base,
      for: () => [{ asset: current, embargo: null }] }
    const joined = { from: () => joined, innerJoin: () => joined, where: () => joined, orderBy: () => [] }
    const target = { from: () => target, leftJoin: () => target, where: () => [{ ...current, embargo: null }] }
    const history = { from: () => history, leftJoin: () => history, where: () => history,
      orderBy: () => history, limit: () => [] }
    const db = { transaction: (fn: (tx: unknown) => unknown) => {
      const queries = [base, joined, target, history]
      return fn({ select: () => queries.shift() })
    } } as unknown as GlimDb
    const app = createApp({ db, config, registerRoutes })
    const actor = { type: 'web' as const, role: 'MEMBER' as const, status: 'ACTIVE' as const, userId: 'u', projectSpaceIds: [] }
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue(actor)
    const path = 'assets/' + asset.id
    const md = await request(app, path + '.md', '')
    expect(md.status).toBe(200)
    expect(md.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
    expect(md.headers.get('cache-control')).toBe('private, no-store')
    expect(md.headers.get('x-content-type-options')).toBe('nosniff')
    const text = await md.text()
    expect(text).toBe(renderAssetMarkdownSpec({ asset, annotationsWithTechniques: [], appOrigin: config.appOrigin }))
    expect(text).not.toContain('private-')
    const detail = await (await request(app, path, '')).json()
    expect(detail).toMatchObject({ kind: 'asset', markdownSpec: text })
    expect(JSON.stringify(detail)).not.toContain('private-')
    current = confidential
    expect(await (await request(app, path, '')).json()).toMatchObject({
      kind: 'asset', markdownSpec: null, capabilities: { canView: true, canExportPrompt: false },
    })
    const blocked = await request(app, path + '.md', '')
    expect(blocked.status).toBe(403)
    expect(await blocked.json()).toMatchObject({ code: 'CONFIDENTIAL_BLOCKED' })
    current = hidden
    expect((await request(app, path + '.md', '')).status).toBe(404)
  })
  it('dispatches both suffixes through Hono with exactly five archived fields', async () => {
    const id = randomUUID()
    const asset = { id, code: 'A-1', title: 'forbidden', status: 'ARCHIVED', spaceType: 'TEAM_PUBLIC',
      licenseType: 'INTERNAL_ORIGINAL', archiveReason: 'done', archivedAt: new Date(), ownerId: 'u' }
    const q = { from: () => q, leftJoin: () => q, where: () => q, for: () => [{ asset, embargo: null }] }
    const db = { transaction: (fn: (tx: unknown) => unknown) => fn({ select: () => q }) } as unknown as GlimDb
    const app = createApp({ db, config, registerRoutes })
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue({
      type: 'web', role: 'MEMBER', status: 'ACTIVE', userId: 'u', projectSpaceIds: [],
    })
    for (const suffix of ['', '.md']) {
      const result = await request(app, 'assets/' + id + suffix, '')
      expect(result.status).toBe(410)
      const error = ApiErrorSchema.parse(await result.json())
      expect(error.code).toBe('ASSET_ARCHIVED')
      expect(AssetTombstoneDtoSchema.parse(error.details?.tombstone).id).toBe(id)
    }
    expect((await request(app, 'assets/' + id + '.md.md', '')).status).toBe(404)
    expect((await app.request('/api/v1/prompts/compile', {
      method: 'POST', headers: { origin: 'https://other.example.org' },
    })).status).toBe(403)
    expect((await request(app, 'picks/resolve?pick=A-1&pick=A-2', '')).status).toBe(400)
  })
})

describe.skipIf(!process.env.DATABASE_URL)('PostgreSQL 17 reference workflow', () => {
  const schema = 'references_' + randomUUID().replaceAll('-', '')
  let db: ReturnType<typeof createDb>
  let created = false
  let app: ApiApp
  let owner: string
  let member: string
  let userId: string
  const grantId = randomUUID()
  const token = newToken()
  const bearer = 'Bearer ' + token
  const [slow, fast, draft, confidential, old, project, archivable, privateOld] =
    [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const
  const api = (path: string, auth: string, body?: unknown, method?: string) => request(app, path, auth, body, method)
  const assetPath = (id: string) => 'assets/' + id
  async function accept(path: string, email: string) {
    const response = await api('auth/accept-invite', '', { email, token: path.split('/').pop(), name: 'Tester', password: newToken() })
    expect(response.status).toBe(200)
    return { cookie: response.headers.getSetCookie()[0]!.split(';')[0]!, id: UserDtoSchema.parse(await response.json()).id }
  }

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!)
    url.searchParams.set('options', `-c search_path=${schema},public`)
    db = createDb(url.toString())
    const pool = db.$client
    const version = await pool.query("SELECT current_setting('server_version_num')::int AS version")
    expect(Math.floor(version.rows[0].version / 10000)).toBe(17)
    await pool.query(`CREATE SCHEMA "${schema}"`)
    created = true
    expect((await pool.query('SELECT current_schema() AS name')).rows[0].name).toBe(schema)
    for (const name of ['0000_wave0_foundation', '0001_wave1_auth']) {
      const migration = await readFile(new URL(`../../../../../packages/db/drizzle/${name}.sql`, import.meta.url), 'utf8')
      await pool.query(migration.replaceAll('"public".', `"${schema}".`))
    }
    app = createApp({ db, config, registerRoutes })
    const email = randomUUID() + '@example.org'
    const admin = await accept(await bootstrapAdmin(db, config.appOrigin, email, 'Admin'), email)
    owner = admin.cookie
    userId = admin.id
    const secondEmail = randomUUID() + '@example.org'
    const invitation = await api('admin/invites', owner, { role: 'MEMBER', email: secondEmail })
    member = (await accept((await invitation.json() as { invitePath: string }).invitePath, secondEmail)).cookie
    const clientId = randomUUID()
    const scopes = ['glim:read', 'glim:cite'] as const
    await db.insert(oauthClients).values({ clientId, id: clientId, redirectUris: [] })
    await db.insert(agentGrants).values({ id: grantId, userId, clientId, clientName: 'Reference test', scopes: [...scopes] })
    await db.insert(oauthAccessTokens).values({ clientId, userId, grantId, issuer: config.appOrigin,
      resources: [config.appOrigin + '/mcp'], scopes: [...scopes], expiresAt: new Date(Date.now() + 600_000),
      id: randomUUID(), token: hashToken(token) })
    const spaceId = randomUUID()
    await db.insert(spaces).values({ id: spaceId, type: 'PROJECT_SPACE', slug: 'unreleased', name: 'Project',
      embargoUntil: new Date(Date.now() + 86400_000) })
    const base = { mediaType: 'VIDEO', ownerId: userId, title: 'Do not leak', originalStorageKey: 'internal-key' } as const
    await db.insert(assets).values([
      { ...base, id: slow, code: 'A-101', licenseType: 'EXTERNAL_INSPIRATION', sourceUrl: 'https://example.org/video?sig=hidden' },
      { ...base, id: fast, code: 'A-104' },
      { ...base, id: draft, code: 'A-105', spaceType: 'PERSONAL_DRAFT' },
      { ...base, id: confidential, code: 'A-106', licenseType: 'CONFIDENTIAL' },
      { ...base, id: old, code: 'A-107', status: 'ARCHIVED', archivedAt: new Date(), archiveReason: 'Old' },
      { ...base, id: project, code: 'A-108', spaceType: 'PROJECT_SPACE', spaceId },
      { ...base, id: archivable, code: 'A-109' },
      { ...base, id: privateOld, code: 'A-110', spaceType: 'PERSONAL_DRAFT' },
    ])
    const domainId = randomUUID()
    await db.insert(domains).values({ id: domainId, slug: 'editing', nameZh: '剪辑', nameEn: 'Editing' })
    const t1 = randomUUID()
    const t2 = randomUUID()
    await db.insert(techniques).values([
      { id: t1, domainId, code: 'T-1', nameEn: 'Slow', nameZh: '慢', rhythmTags: ['慢', 'smooth'], promptSnippetEn: 'soft cut' },
      { id: t2, domainId, code: 'T-2', nameEn: 'Fast', nameZh: '快', rhythmTags: ['卡点'] },
    ])
    await db.insert(annotations).values([slow, fast, draft, old, project].map(assetId => ({
      assetId, techniqueId: assetId === fast ? t2 : t1, scopeType: 'TIME_RANGE' as const, startMs: 2000, endMs: 5000,
    })))
    await db.insert(annotations).values([{ assetId: fast, techniqueId: t1 },
      { assetId: slow, techniqueId: t2, state: 'AI', note: 'unconfirmed' }])
  }, 45_000)

  afterAll(async () => {
    try {
      if (created) await db.$client.query(`DROP SCHEMA "${schema}" CASCADE`)
    } finally { await db?.$client.end() }
  })

  it('returns identical Markdown to Web and the MCP catalog, with filtered sibling clips', async () => {
    const response = await api(assetPath(slow) + '.md', member)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    const md = await response.text()
    const mcp = McpGetAssetOutputSchema.parse(await (await api(assetPath(slow), bearer)).json())
    expect(md).toEqual(mcp.markdown)
    expect(md).toContain('soft cut')
    expect(md).not.toMatch(/hidden|internal-key|unconfirmed/)
    const web = await (await api(assetPath(slow), member)).json() as { sameTechniqueClips: { id: string }[] }
    expect(web.sameTechniqueClips.map(item => item.id)).toEqual([fast])
    expect((await api(assetPath(draft) + '.md', member)).status).toBe(404)
    expect((await api(assetPath(confidential) + '.md', bearer)).status).toBe(404)
    expect((await api(assetPath(old) + '.md', member)).status).toBe(410)
  })

  it('checks every reference and compiles only authorized, non-confidential batches', async () => {
    const compile = (...ids: string[]) => api('prompts/compile', member, {
      items: ids.map(assetId => ({ assetId })), target: 'VIDEO_GEN', purpose: 'Mood study', locale: 'en',
    })
    const forbidden = await compile(slow, confidential)
    expect(forbidden.status).toBe(403)
    expect(await forbidden.json()).toMatchObject({ code: 'CONFIDENTIAL_BLOCKED' })
    for (const id of [draft, old, project, randomUUID()]) expect((await compile(slow, id)).status).toBe(404)
    const result = CompilePromptResponseSchema.parse(await (await compile(slow, fast)).json())
    expect(result.skeleton.source).toContain('EXTERNAL_INSPIRATION')
    expect(result.skeleton.borrow).toContain('editing')
    expect(result.skeleton.doNotBorrow).toContain('Inspiration only')
    expect(result.warnings.map(w => w.code)).toEqual(['RHYTHM_CONFLICT', 'INSPIRATION_GUARDRAIL'])
    const zh = await api('prompts/compile', member, {
      items: [{ assetId: slow }, { assetId: fast }], target: 'VIDEO_GEN', purpose: '参考',
    })
    const { prompt } = CompilePromptResponseSchema.parse(await zh.json())
    expect(prompt).toContain('外部参考·仅灵感')
    expect(prompt).toContain('内部原创')
    expect(prompt).not.toMatch(/EXTERNAL_INSPIRATION|INTERNAL_ORIGINAL/)
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'PROMPT_COMPILE'))).toHaveLength(2)
  })

  it('returns only ordered matches and a count for excluded picks', async () => {
    const response = await api('picks/resolve?pick=A-104,A-105,A-107,A-108,A-101,A-555', member)
    expect(await response.json()).toEqual({
      items: [{ assetId: fast, code: 'A-104' }, { assetId: slow, code: 'A-101' }], filteredCount: 4,
    })
  })

  it('serializes retries, records provenance once and rejects key reuse across assets', async () => {
    const input = { assetId: slow, source: 'WEB_COPY', idempotencyKey: randomUUID() }
    const [a, b] = await Promise.all([api('citations', owner, input), api('citations', owner, input)])
    expect(a.status).toBe(200)
    expect(CitationDtoSchema.parse(await a.json())).toEqual(await b.json())
    expect((await api('citations', owner, { ...input, assetId: fast })).status).toBe(409)
    expect((await db.select().from(assets).where(eq(assets.id, slow)))[0]?.citationCount).toBe(1)
    expect(await db.select().from(citations).where(eq(citations.assetId, slow))).toHaveLength(1)
    expect(await db.select().from(domainEvents).where(eq(domainEvents.type, 'CITATION_RECORDED'))).toHaveLength(1)
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'CITATION_RECORD'))).toHaveLength(1)
    const agent = { assetId: fast, source: 'MCP_AGENT', idempotencyKey: randomUUID() }
    expect(await (await api('citations', bearer, agent)).json()).toMatchObject({ grantId, userId })
    expect(await (await api(assetPath(fast) + '/citations', member)).json()).toMatchObject([{ grantId, userId }])
    expect((await api('citations', member, agent)).status).toBe(403)
    for (const assetId of [confidential, old, draft, project, randomUUID()]) {
      const missing = await api('citations', bearer, { ...agent, assetId })
      expect(missing.status).toBe(404)
      expect(await missing.json()).toMatchObject({ code: 'NOT_FOUND' })
    }
    const blocked = await api('citations', member, { ...input, assetId: confidential })
    expect(blocked.status).toBe(403)
    expect(await blocked.json()).toMatchObject({ code: 'CONFIDENTIAL_BLOCKED' })
  })

  it('requires confirmation and a reason, keeps only authorized tombstones, never redirects', async () => {
    const archive = (id: string, auth: string, body: unknown) => api(assetPath(id) + '/archive', auth, body)
    const input = { confirm: true, reason: 'Retired' }
    expect((await archive(archivable, owner, { reason: 'Retired' })).status).toBe(400)
    expect((await archive(archivable, owner, { confirm: true, reason: ' ' })).status).toBe(400)
    expect((await archive(archivable, member, input)).status).toBe(403)
    expect((await archive(archivable, bearer, input)).status).toBe(403)
    const tombstone = AssetTombstoneDtoSchema.parse(await (await archive(archivable, owner, input)).json())
    const gone = await api(assetPath(archivable), member)
    expect(gone.status).toBe(410)
    expect(ApiErrorSchema.parse(await gone.json()).details).toEqual({ tombstone })
    expect((await archive(privateOld, owner, input)).status).toBe(200)
    expect((await api(assetPath(privateOld), member)).status).toBe(404)
    expect((await api(assetPath(privateOld) + '.md', member)).status).toBe(404)
    expect(await db.select().from(domainEvents).where(eq(domainEvents.type, 'ASSET_ARCHIVED'))).toHaveLength(2)
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'ASSET_ARCHIVE'))).toHaveLength(2)
  })

  it('maintains one favorite, owner-only writes and permission-filtered shared counts and items', async () => {
    const toggle = () => api('favorites/' + fast + '/toggle', owner, {})
    expect(await (await toggle()).json()).toMatchObject({ favorited: true })
    expect(await (await toggle()).json()).toMatchObject({ favorited: false })
    expect(await (await api('collections', owner)).json()).toMatchObject([{ isFavorite: true, itemCount: 0 }])
    const row = CollectionDtoSchema.parse(await (await api('collections', owner, { name: 'Study' })).json())
    const path = 'collections/' + row.id
    expect((await api(path, member)).status).toBe(404)
    for (const assetId of [draft, fast]) expect((await api(path + '/items', owner, { assetId })).status).toBe(201)
    expect((await api(path, owner, { isShared: true, name: 'Motion study' }, 'PATCH')).status).toBe(200)
    const detail = await (await api(path, member)).json()
    expect(detail).toMatchObject({ collection: { itemCount: 1 }, items: [{ assetId: fast }] })
    expect(JSON.stringify(detail)).not.toContain(draft)
    expect(await (await api('collections', member)).json()).toMatchObject([{ name: 'Motion study', itemCount: 1 }])
    expect((await api(path, member, undefined, 'DELETE')).status).toBe(404)
    expect((await api(path + '/items/' + fast, owner, undefined, 'DELETE')).status).toBe(204)
    expect((await api(path, owner, undefined, 'DELETE')).status).toBe(204)
    expect((await api(path, owner)).status).toBe(404)
  })
})
