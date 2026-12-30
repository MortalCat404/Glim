import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  AnnotationDtoSchema, ApiErrorSchema, AssetDtoSchema, CompleteUploadResponseSchema, McpListInboxOutputSchema,
  UserDtoSchema, type AssetDto, type McpActorContext,
} from '@glim/contracts'
import {
  createAsset, listInbox, publishDraft, suggestAnnotationsForInbox,
} from '@glim/core/ingest'
import {
  agentGrants, annotations, assets, assetVersions, auditLogs, createDb, domainEvents, domains, spaceMembers,
  spaces, techniques, uploadSessions, type GlimDb,
} from '@glim/db'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, type ApiApp, type ApiDeps } from '../../app.js'
import { newToken } from '../../auth/common.js'
import * as middleware from '../../auth/middleware.js'
import { bootstrapAdmin } from '../../cli/bootstrap-admin.js'
import { registerAnnotationRoutes } from '../annotations.js'
import { registerAssetIngestRoutes } from '../assets.js'

const config = { appOrigin: 'https://glim.example.org', authSecret: newToken() }
function registerRoutes(app: ApiApp, deps: ApiDeps) {
  registerAssetIngestRoutes(app, deps)
  registerAnnotationRoutes(app, deps)
}

const root = '/api/v1/assets'
const inbox = '/api/v1/inbox'
const one = (id: string) => root + '/' + id
const notes = (id: string) => one(id) + '/annotations'

it('protects all handlers before any database access, including error responses', async () => {
  const app = createApp({ db: {} as GlimDb, config, registerRoutes })
  const item = one(randomUUID())
  const list = item + '/annotations'
  const note = list + '/' + randomUUID()
  for (const [method, path] of [
    ['POST', root], ['POST', root + '/check-duplicates'], ['GET', inbox], ['PATCH', item],
    ['POST', item + '/publish'], ['POST', item + '/merge-contribution'], ['GET', list], ['POST', list],
    ['PATCH', note], ['POST', note + '/confirm'], ['POST', note + '/reject'], ['DELETE', note],
  ] as const) {
    const res = await app.request(path, { method, headers: { Origin: 'https://foreign.example.org' } })
    expect(res.status).toBe(403)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(ApiErrorSchema.parse(await res.json()).code).toBe('FORBIDDEN')
  }
  expect((await app.request(inbox)).status).toBe(401)
  expect((await app.request(root, { method: 'POST' })).status).toBe(403)
  expect((await app.request(root, { method: 'POST', headers: { origin: config.appOrigin } })).status).toBe(401)
})

it('returns structured validation errors for malformed input before starting a mutation', async () => {
  const app = createApp({ db: {} as GlimDb, config, registerRoutes })
  const auth = vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue({
    type: 'web', userId: 'tester', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [],
  })
  try {
    for (const [path, body] of [
      [root, '{'], [root, '{}'], [root, '{"motionCode":"x","ownerId":"forged"}'],
      [notes(randomUUID()), '{"state":"CONFIRMED"}'], [root + '/check-duplicates', '{"phash":"110"}'],
    ] as const) {
      const response = await app.request(path, { method: 'POST', body,
        headers: { origin: config.appOrigin, 'content-type': 'application/json', 'x-request-id': 'invalid-input' } })
      expect(response.status).toBe(400)
      expect(response.headers.get('Cache-Control')).toBe('private, no-store')
      expect(ApiErrorSchema.parse(await response.json())).toMatchObject({ code: 'VALIDATION_ERROR', requestId: 'invalid-input' })
    }
  } finally { auth.mockRestore() }
})

it('maps literal SSRF denials to HTTP 400 on create, edit and duplicate checks', async () => {
  const app = createApp({ db: {} as GlimDb, config, registerRoutes })
  const auth = vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue({
    type: 'web', userId: 'tester', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [],
  })
  try {
    for (const [method, path] of [['POST', root], ['PATCH', one(randomUUID())], ['POST', root + '/check-duplicates']] as const) {
      for (const sourceUrl of ['http://127.0.0.1/secret', 'http://localhost/x', 'file:///etc', 'https://u:p@example.org']) {
        const response = await app.request(path, { method, body: JSON.stringify({ sourceUrl }),
          headers: { origin: config.appOrigin, 'content-type': 'application/json' } })
        expect(response.status).toBe(400)
        expect(ApiErrorSchema.parse(await response.json()).code).toBe('SSRF_BLOCKED')
      }
    }
  } finally { auth.mockRestore() }
})

describe.skipIf(!process.env.DATABASE_URL)('ingest with live PostgreSQL 17 and Better Auth', () => {
  const schema = 'ingest_' + randomUUID().replaceAll('-', '')
  let db: ReturnType<typeof createDb>
  let app: ApiApp
  let owner: string
  let member: string
  let ownerId: string
  let techniqueId: string
  let project: string
  let mcp: McpActorContext

  async function request(cookie: string, path: string, method = 'GET', data?: unknown, status = 200) {
    const response = await app.request(path, {
      method, headers: { cookie, origin: config.appOrigin, 'content-type': 'application/json' },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    })
    expect(response.status, method + ' ' + path).toBe(status)
    if (status === 204) return null
    const body: unknown = await response.json()
    if (status >= 400) ApiErrorSchema.parse(body)
    return body
  }

  async function accept(link: string, email: string) {
    const res = await app.request('/api/v1/auth/accept-invite', {
      method: 'POST', headers: { origin: config.appOrigin, 'content-type': 'application/json' },
      body: JSON.stringify({ email, token: link.split('/').pop(), name: 'Contributor', password: newToken() }),
    })
    expect(res.status).toBe(200)
    return { id: UserDtoSchema.parse(await res.json()).id, cookie: res.headers.getSetCookie()[0]!.split(';')[0]! }
  }

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!)
    url.searchParams.set('options', `-c search_path=${schema},public`)
    db = createDb(url.toString())
    const pool = db.$client
    await pool.query(`CREATE SCHEMA "${schema}"`)
    const check = await pool.query("SELECT current_schema() AS name, current_setting('server_version_num')::int AS version")
    expect(check.rows[0].name).toBe(schema)
    expect(check.rows[0].version).toBeGreaterThanOrEqual(170000)
    const migrations = new URL('../../../../../packages/db/drizzle/', import.meta.url)
    const journal = JSON.parse(await readFile(new URL('meta/_journal.json', migrations), 'utf8'))
    for (const { tag } of journal.entries) {
      const ddl = await readFile(new URL(`${tag}.sql`, migrations), 'utf8')
      await pool.query(ddl.replaceAll('"public".', `"${schema}".`))
    }
    app = createApp({ db, config, registerRoutes })
    const email = randomUUID() + '@example.org'
    const admin = await accept(await bootstrapAdmin(db, config.appOrigin, email, 'Admin'), email)
    owner = admin.cookie
    ownerId = admin.id
    const email2 = randomUUID() + '@example.org'
    const invite = await request(owner, '/api/v1/admin/invites', 'POST', { email: email2, role: 'MEMBER' }, 201) as { invitePath: string }
    member = (await accept(invite.invitePath, email2)).cookie
    const [domain] = await db.insert(domains).values({ slug: 'motion', nameZh: '动效', nameEn: 'Motion' }).returning()
    const [technique] = await db.insert(techniques).values({
      code: 'T-1', domainId: domain!.id, nameZh: '弹簧', nameEn: 'Spring',
    }).returning()
    techniqueId = technique!.id
    const [space] = await db.insert(spaces).values({ type: 'PROJECT_SPACE', name: 'Test', slug: 'test' }).returning()
    project = space!.id
    await db.insert(spaceMembers).values({ spaceId: project, userId: ownerId })
    const [grant] = await db.insert(agentGrants).values({
      userId: ownerId, clientId: randomUUID(), clientName: 'test', scopes: ['glim:inbox:write', 'glim:read'],
    }).returning()
    mcp = { type: 'mcp', userId: ownerId, role: 'ADMIN', status: 'ACTIVE', projectSpaceIds: [],
      grantId: grant!.id, grantRevoked: false, grantExpiresAt: null, allowConfidentialRead: false, scopes: grant!.scopes }
  }, 45_000)

  afterAll(async () => {
    if (db) {
      try { await db.$client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`) }
      finally { await db.$client.end() }
    }
  })

  const capture = async (data: object, cookie = owner) =>
    CompleteUploadResponseSchema.parse(await request(cookie, root, 'POST', data, 201)).asset
  const whole = () => ({ techniqueId, scopeType: 'WHOLE' as const })
  const add = async (asset: AssetDto, data: object, cookie = owner) =>
    AnnotationDtoSchema.parse(await request(cookie, notes(asset.id), 'POST', data, 201))

  it('infers licenses with no description, indexes immediately and rejects credential URLs and unverified uploads', async () => {
    const link = await capture({ sourceUrl: 'https://example.org/test' })
    expect(link).toMatchObject({ processState: 'READY', title: null, whySaved: null, licenseType: 'EXTERNAL_INSPIRATION' })
    expect(await capture({ motionCode: 'move()' })).toMatchObject({ licenseType: 'INTERNAL_ORIGINAL', completeness: 10 })
    const scoped = { sourceUrl: 'https://example.org/secret', spaceType: 'PROJECT_SPACE', spaceId: project }
    expect(await capture(scoped)).toMatchObject({ licenseType: 'CONFIDENTIAL' })
    await request(member, root, 'POST', scoped, 403)
    await request(owner, root, 'POST', {}, 400)
    await request(owner, root, 'POST', { uploadSessionId: randomUUID() }, 400)
    await request(owner, root, 'POST', { sourceUrl: 'https://u:p@example.org' }, 400)
    const updated = AssetDtoSchema.parse(await request(owner, one(link.id), 'PATCH', { title: '镜头', whySaved: 'Spring' }))
    expect(updated.completeness).toBe(55)
    const [match] = await db.select({ found: sql<boolean>`${assets.searchVector} @@ plainto_tsquery('simple', 'spring')` })
      .from(assets).where(eq(assets.id, link.id))
    expect(match?.found).toBe(true)
    await request(member, one(link.id), 'PATCH', { title: 'hidden' }, 404)
  })

  it('serializes concurrent bookmarks above the short seed range without creating versions', async () => {
    await db.insert(assets).values(['A-1079', 'A-18446744073709551615'].map(code =>
      ({ code, ownerId, mediaType: 'IMAGE' as const, spaceType: 'TEAM_PUBLIC' as const })))
    const bookmarks = await Promise.all(['one', 'two'].map(path => capture({ sourceUrl: 'https://example.com/' + path })))
    expect(bookmarks.map(asset => asset.code).sort()).toEqual(['A-1080', 'A-1081'])
    for (const bookmark of bookmarks) {
      expect(bookmark.processState).toBe('READY')
      expect(bookmark.code).toMatch(/^A-[0-9]{4,7}$/)
      expect(await db.select().from(assetVersions).where(eq(assetVersions.assetId, bookmark.id))).toHaveLength(0)
    }
  })

  it('enriches only the owner’s completed upload and retains its verified asset identity', async () => {
    const [existing] = await db.insert(assets).values({
      ownerId, mediaType: 'IMAGE', spaceType: 'PERSONAL_DRAFT', code: 'A-101', sha256: 'b'.repeat(64),
    }).returning()
    const [session] = await db.insert(uploadSessions).values({
      ownerId, fileName: 'image.png', mediaType: 'IMAGE', mimeType: 'image/png', sizeBytes: 123,
      storageDriver: 'local', tmpStorageKey: 'tmp-uploads/' + randomUUID(), status: 'COMPLETED',
      assetId: existing!.id, completedAt: new Date(), expiresAt: new Date(Date.now() + 60_000),
    }).returning()
    const input = { uploadSessionId: session!.id, whySaved: 'Soft light' }
    await request(member, root, 'POST', input, 400)
    expect(await capture(input)).toMatchObject({
      id: existing!.id, licenseType: 'INTERNAL_ORIGINAL', whySaved: 'Soft light', completeness: 25,
    })
    expect(await db.select().from(assets).where(eq(assets.sha256, 'b'.repeat(64)))).toHaveLength(1)
  })

  it('intersects exact SHA, normalized source and native 64-bit XOR with visibility, including the distance cutoff', async () => {
    const sourceUrl = 'https://EXAMPLE.org/video/?utm_campaign=a&x=1'
    const sha256 = 'a'.repeat(64)
    const phash = '0'.repeat(64)
    const visible = await capture({ sourceUrl, spaceType: 'TEAM_PUBLIC' })
    const hidden = await capture({ sourceUrl })
    const restricted = await capture({ sourceUrl, spaceType: 'PROJECT_SPACE', spaceId: project })
    for (const row of [visible, hidden, restricted]) {
      await db.update(assets).set({ sha256, phash: '1'.repeat(6) + '0'.repeat(58) }).where(eq(assets.id, row.id))
    }
    const far = await capture({ motionCode: 'test', spaceType: 'TEAM_PUBLIC' })
    await db.update(assets).set({ phash: '1'.repeat(7) + '0'.repeat(57) }).where(eq(assets.id, far.id))
    const check = (data: object) => request(member, root + '/check-duplicates', 'POST', data)
    for (const [matchType, data] of [
      ['SHA256', { sha256 }], ['SOURCE_URL', { sourceUrl: 'https://example.org/video?x=1&fbclid=b' }], ['PHASH', { phash }],
    ] as const) {
      expect(await check(data)).toEqual({ duplicates: [{ assetId: visible.id, code: visible.code, matchType,
        hammingDistance: matchType === 'PHASH' ? 6 : null }] })
    }
    expect(await check({ sha256, phash, excludeAssetId: visible.id })).toEqual({ duplicates: [] })
    await request(member, root + '/check-duplicates', 'POST', { phash: '010' }, 400)
  })

  it('appends a member contribution atomically without replacing confirmed work', async () => {
    const asset = await capture({ motionCode: 'move()', whySaved: 'original', spaceType: 'TEAM_PUBLIC' })
    const existing = await add(asset, whole())
    const path = one(asset.id) + '/merge-contribution'
    const merged = AssetDtoSchema.parse(await request(member, path, 'POST', {
      appendWhySaved: 'second', annotations: [{ ...whole(), note: 'alternative' }],
    }))
    expect(merged.whySaved).toBe('original\nsecond')
    expect(merged.annotations).toEqual(expect.arrayContaining([existing, expect.objectContaining({ state: 'AI' })]))
    expect(merged.annotations).toHaveLength(2)
    await request(member, path, 'POST', { appendWhySaved: 'no', annotations: [{ ...whole(), techniqueId: randomUUID() }] }, 400)
    const [row] = await db.select().from(assets).where(eq(assets.id, asset.id))
    expect(row?.whySaved).toBe(merged.whySaved)
    const events = await db.select().from(domainEvents).where(eq(domainEvents.resourceId, asset.id))
    expect(events.map(e => e.type)).toEqual(expect.arrayContaining(['ANNOTATIONS_CHANGED', 'ASSET_CHANGED']))
  })

  it('supports independent ranges, geometry replacement, confirmation, rejection history and deletion', async () => {
    const asset = await capture({ sourceUrl: 'https://example.org/clip', mediaType: 'VIDEO', spaceType: 'TEAM_PUBLIC' })
    const first = await add(asset, { techniqueId, scopeType: 'TIME_RANGE', startMs: 0, endMs: 200 })
    const second = await add(asset, { techniqueId, scopeType: 'TIME_RANGE', startMs: 500, endMs: 900 }, member)
    expect(first.state).toBe('CONFIRMED')
    expect(second.state).toBe('AI')
    const path = notes(asset.id) + '/'
    await request(owner, notes(asset.id), 'POST', { ...whole(), state: 'CONFIRMED' }, 400)
    const [old] = await db.insert(techniques).values({
      domainId: (await db.select().from(domains))[0]!.id, nameZh: '旧', nameEn: 'Old', code: 'T-99', status: 'DEPRECATED',
    }).returning()
    await request(owner, notes(asset.id), 'POST', { ...whole(), techniqueId: old!.id }, 400)
    const geometry = { scopeType: 'REGION', region: { x: 0, y: 0, width: 0.5, height: 1 } }
    expect(await request(owner, path + first.id, 'PATCH', geometry)).toMatchObject({ ...geometry, startMs: null, endMs: null })
    await request(member, path + second.id + '/confirm', 'POST', {}, 403)
    expect(await request(owner, path + second.id + '/confirm', 'POST', { note: 'ok' }))
      .toMatchObject({ state: 'CONFIRMED', note: 'ok', startMs: 500 })
    await request(owner, path + second.id + '/reject', 'POST', {}, 409)
    const third = await add(asset, whole(), member)
    await request(owner, path + third.id + '/reject', 'POST', {}, 204)
    const [rejected] = await db.select().from(annotations).where(eq(annotations.id, third.id))
    expect(rejected?.rejectedAt).toBeInstanceOf(Date)
    await request(owner, path + first.id, 'DELETE', undefined, 204)
    expect(await request(owner, notes(asset.id))).toEqual({ annotations: [expect.objectContaining({ id: second.id })] })
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.resourceId, second.id))
    expect(logs.map(log => log.action)).toContain('ANNOTATION_CONFIRM')
  })

  it('retains signed query data for dedupe only, including create, inbox, publish and merge', async () => {
    const sourceUrl = 'https://cdn.example.org/clips/sample.mp4?X-Amz-Signature=deadbeef&token=secret123#frag'
    const clean = 'https://cdn.example.org/clips/sample.mp4'
    const created = await request(owner, root, 'POST', { sourceUrl }, 201)
    const { asset } = CompleteUploadResponseSchema.parse(created)
    const again = await request(owner, root, 'POST', { sourceUrl }, 201)
    expect(again).toMatchObject({ duplicates: [{ assetId: asset.id, matchType: 'SOURCE_URL' }] })
    const different = await request(owner, root, 'POST', { sourceUrl: sourceUrl.replace('secret123', 'other') }, 201)
    expect(different).toMatchObject({ duplicates: [] })
    const page = await request(owner, inbox)
    expect(page).toMatchObject({ items: expect.arrayContaining([expect.objectContaining({ id: asset.id, sourceUrl: clean })]) })
    const path = one(asset.id)
    const updated = await request(owner, path, 'PATCH', { title: 'Study' })
    const published = await request(owner, path + '/publish', 'POST')
    const merged = await request(member, path + '/merge-contribution', 'POST', { appendWhySaved: 'Note' })
    for (const result of [asset, updated, published, merged]) expect(result).toMatchObject({ sourceUrl: clean })
    expect(JSON.stringify([created, again, different, page, updated, published, merged]))
      .not.toMatch(/deadbeef|secret123|X-Amz-Signature|#frag/)
    const [stored] = await db.select().from(assets).where(eq(assets.id, asset.id))
    expect(stored?.sourceUrl).toBe(sourceUrl.split('#')[0])
  })

  it('limits MCP to own non-confidential drafts and projects only shot times to web inbox pages', async () => {
    const { asset } = await createAsset(db, mcp, {
      motionCode: 'run()', spaceType: 'TEAM_PUBLIC', annotations: [{ ...whole(), confidence: 0.6 }],
    }, randomUUID())
    expect(asset.spaceType).toBe('PERSONAL_DRAFT')
    expect(asset.annotations[0]?.state).toBe('AI')
    const confirmed = await add(asset, whole())
    expect(await suggestAnnotationsForInbox(db, mcp, asset.id, [whole()], randomUUID()))
      .toEqual([expect.objectContaining({ state: 'AI' })])
    await expect(createAsset(db, mcp, { motionCode: 'a', licenseType: 'CONFIDENTIAL' }, randomUUID()))
      .rejects.toMatchObject({ code: 'CONFIDENTIAL_BLOCKED' })
    const confidential = await capture({ motionCode: 'a', licenseType: 'CONFIDENTIAL' })
    const team = await capture({ motionCode: 'b', spaceType: 'TEAM_PUBLIC' })
    const other = await capture({ motionCode: 'c' }, member)
    for (const denied of [confidential, team, other]) {
      await expect(suggestAnnotationsForInbox(db, mcp, denied.id, [whole()], randomUUID())).rejects.toMatchObject({ status: expect.any(Number) })
    }
    const page = McpListInboxOutputSchema.parse(await listInbox(db, mcp, { includeIncompleteTeam: true }))
    expect(page.items.every(a => a.ownerId === ownerId && a.licenseType !== 'CONFIDENTIAL')).toBe(true)
    expect(page.items.find(a => a.id === asset.id)?.annotations).toContainEqual(confirmed)
    const video = await capture({ sourceUrl: 'https://example.org/movie', mediaType: 'VIDEO' })
    await db.insert(assetVersions).values({ assetId: video.id, version: 1, storageKey: 'private-fixture',
      mimeType: 'video/mp4', sizeBytes: 1, createdBy: ownerId,
      derivativesManifest: { shotBoundariesMs: [400, 900], poster: { storageKey: 'private-fixture' } } })
    const web = await request(owner, inbox + '?limit=1') as { nextCursor: string; items: AssetDto[] }
    expect(web.items[0]).toMatchObject({ id: video.id, shotsMs: [400, 900] })
    expect(JSON.stringify(web)).not.toContain('private-fixture')
    expect(JSON.stringify(await request(owner, inbox + '?cursor=' + encodeURIComponent(web.nextCursor)))).not.toContain(video.id)
  })

  it('only allows the web owner to publish a draft and denies stale grants', async () => {
    const draft = await capture({ motionIdea: { trigger: 'tap', change: 'open', endState: 'full' } })
    const path = one(draft.id) + '/publish'
    await request(member, path, 'POST', {}, 404)
    await expect(publishDraft(db, mcp, draft.id, randomUUID())).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await request(owner, path, 'POST')).toMatchObject({ spaceType: 'TEAM_PUBLIC' })
    await request(owner, path, 'POST', {}, 409)
    await db.update(agentGrants).set({ revokedAt: new Date() }).where(eq(agentGrants.id, mcp.grantId))
    await expect(listInbox(db, mcp)).rejects.toMatchObject({ code: 'GRANT_REVOKED' })
  })
})
