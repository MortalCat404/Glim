import { randomUUID } from 'node:crypto'
import {
  DomainEventSchema, ProposedTechniquesResponseSchema, TaxonomySnapshotDtoSchema, TechniqueDtoSchema, type McpActorContext, type WebActorContext,
} from '@glim/contracts'
import { getDiscoverFeed, getSearchSuggestions, searchAssets } from '@glim/core/search'
import { getTechniqueDetail, mergeTechnique, rejectTechnique } from '@glim/core/taxonomy'
import {
  accounts, annotations, assets, auditLogs, createDb, domainEvents, domains, spaces, techniqueRelations,
  techniques, users, type GlimDb, type GlimTx,
} from '@glim/db'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, type ApiApp } from '../../app.js'
import { createAuth } from '../../auth/better-auth.js'
import { newToken } from '../../auth/common.js'
import * as middleware from '../../auth/middleware.js'
import { registerEventRoutes } from '../events.js'
import { registerSearchRoutes } from '../search.js'
import { registerTaxonomyRoutes } from '../taxonomy.js'

const config = { appOrigin: 'https://glim.example.org', authSecret: newToken() }
const web: WebActorContext = { type: 'web', userId: 'member', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [] }
const mcp: McpActorContext = { ...web, type: 'mcp', scopes: ['glim:read'], grantId: randomUUID(),
  grantRevoked: false, grantExpiresAt: null, allowConfidentialRead: false }
const json = (body: unknown, cookie = '') => ({
  method: 'POST', headers: { origin: config.appOrigin, cookie, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
const team = randomUUID()
const camera = randomUUID()
const push = randomUUID()
const zoom = randomUUID()
const draft = randomUUID()
const project = randomUUID()
const archived = randomUUID()
const restricted = randomUUID()
const phrase = '镜头慢慢靠近'

let db: ReturnType<typeof createDb>

// Shadow only the test connection's tables. No deletion, truncation, shared
// fixtures, public event traffic or dependence on other tracks' test data.
function fixture(run: (tx: GlimTx, app: ApiApp, login: (id: string) => Promise<string>) => Promise<void>) {
  return db.transaction(async tx => {
    for (const table of ['users', 'sessions', 'accounts', 'spaces', 'space_members', 'assets', 'annotations',
      'techniques', 'domains', 'technique_relations', 'audit_logs', 'domain_events']) {
      await tx.execute(sql`create temp table ${sql.identifier(table)}
        (like public.${sql.identifier(table)} including all) on commit drop`)
    }
    await tx.insert(users).values(['member', 'curator', 'admin', 'owner'].map(id => ({
      id, email: id + '@example.org', name: id, role: id === 'curator' ? 'CURATOR' as const :
        id === 'admin' ? 'ADMIN' as const : 'MEMBER' as const,
    })))
    await tx.insert(domains).values({ id: camera, slug: 'camera_movement', nameZh: '运镜', nameEn: 'Camera' })
    await tx.insert(spaces).values({ id: project, name: 'Sealed', slug: 'sealed', type: 'PROJECT_SPACE',
      embargoUntil: new Date(Date.now() + 86_400_000) })
    const base = { ownerId: 'owner', mediaType: 'VIDEO' as const, title: 'At the station', isFeatured: true }
    await tx.insert(assets).values([
      { ...base, id: team, code: 'A-1', useTags: ['opening'], styleTags: ['calm'], isFeatured: false },
      { ...base, id: draft, code: 'A-2', spaceType: 'PERSONAL_DRAFT' },
      { ...base, id: project, code: 'A-3', spaceType: 'PROJECT_SPACE', spaceId: project },
      { ...base, id: archived, code: 'A-4', status: 'ARCHIVED', archivedAt: new Date(), archiveReason: 'old' },
      { ...base, id: restricted, code: 'A-5', licenseType: 'CONFIDENTIAL' },
    ])
    await tx.insert(techniques).values([
      { id: push, code: 'T-1', nameZh: '缓慢推镜', nameEn: 'Slow dolly', aliasesZh: [phrase],
        aliasesEn: ['camera slowly moves closer'], domainId: camera, demoAssetId: draft },
      { id: zoom, code: 'T-2', nameZh: '变焦', nameEn: 'Zoom', summaryEn: 'Lens only', domainId: camera },
    ])
    await tx.insert(techniqueRelations).values({ techniqueId: push, relatedTechniqueId: zoom, type: 'CONFUSABLE' })
    await tx.insert(annotations).values([team, draft, project, archived, restricted].map(assetId => ({
      assetId, techniqueId: push, scopeType: 'TIME_RANGE' as const, startMs: 100, endMs: 700,
    })))
    const auth = createAuth(tx, config)
    const app = createApp({ db: tx, auth, config, registerRoutes(app, deps) {
      registerTaxonomyRoutes(app, deps)
      registerSearchRoutes(app, deps)
      registerEventRoutes(app, deps)
    } })
    async function login(id: string) {
      const password = newToken()
      await tx.insert(accounts).values({ id: randomUUID(), accountId: id, userId: id, providerId: 'credential',
        password: await (await auth.$context).password.hash(password) })
      const response = await app.request('/api/v1/auth/sign-in', json({ email: id + '@example.org', password }))
      expect(response.status).toBe(200)
      return response.headers.getSetCookie()[0]!.split(';')[0]!
    }
    await run(tx, app, login)
  })
}

describe.skipIf(!process.env.DATABASE_URL)('discovery on PostgreSQL 17', () => {
  beforeAll(async () => {
    db = createDb()
    const version = await db.execute(sql`select current_setting('server_version_num')::int as version`)
    expect(Number(version.rows[0]?.version)).toBeGreaterThanOrEqual(170000)
  })
  afterAll(async () => { await db?.$client.end() })

  it('pins bilingual colloquial aliases and finds unrelated titles through annotations', () =>
    fixture(async (tx, app, login) => {
      const headers = { cookie: await login('member') }
      for (const query of [phrase, 'CAMERA slowly moves closer']) {
        const response = await app.request('/api/v1/search?query=' + encodeURIComponent(query), { headers })
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ matchedTechniques: [{ id: push, nameZh: '缓慢推镜', demoAssetId: null }],
          totalCount: 2, items: expect.arrayContaining([expect.objectContaining({ id: team })]) })
      }
      const filters = { query: phrase, domains: ['camera_movement'] as const, techniqueIds: [push],
        useTags: ['opening'], styleTags: ['calm'] }
      expect((await searchAssets(tx, web, { ...filters, domains: [...filters.domains] })).items.map(a => a.id)).toEqual([team])
      expect((await searchAssets(tx, web, { excludeTechniqueIds: [push] })).totalCount).toBe(0)
      const page = await searchAssets(tx, web, { limit: 1, sort: 'featured' })
      expect(page).toMatchObject({ totalCount: 2, nextCursor: '1', items: [{ id: restricted }] })
      expect((await searchAssets(tx, web, { cursor: page.nextCursor!, sort: 'featured' })).items[0]?.id).toBe(team)
      expect((await app.request('/api/v1/search?limit=-1', { headers })).status).toBe(400)
      expect((await app.request('/api/v1/techniques/search?query=Zoom', { headers })).status).toBe(200)
      const snapshot = TaxonomySnapshotDtoSchema.parse(await (await app.request('/api/v1/taxonomy', { headers })).json())
      expect(snapshot.domains).toHaveLength(7)
      expect(JSON.stringify(snapshot)).not.toContain(draft)
      const [incomplete] = await tx.insert(assets).values({
        code: 'A-6', ownerId: web.userId, spaceType: 'PERSONAL_DRAFT', mediaType: 'VIDEO',
        whySaved: phrase, citationCount: 99,
      }).returning({ id: assets.id })
      const ranked = await searchAssets(tx, web, { query: phrase })
      expect(ranked.totalCount).toBe(3)
      expect(ranked.items.at(-1)?.id).toBe(incomplete!.id)
      expect((await searchAssets(tx, mcp, { query: phrase })).totalCount).toBe(1)
    }))

  it('uses the same permission boundary for totals, rankings, suggestions, demo IDs, examples and feed', () =>
    fixture(async tx => {
      for (const actor of [web, mcp]) {
        const hidden = [draft, project, archived, ...(actor.type === 'mcp' ? [restricted] : [])]
        const search = await searchAssets(tx, actor, { query: phrase })
        const feed = await getDiscoverFeed(tx, actor)
        const suggestions = await getSearchSuggestions(tx, actor, phrase)
        expect(search.totalCount).toBe(5 - hidden.length)
        expect(feed.highFrequencyTechniques[0]?.frequency).toBe(search.totalCount)
        for (const id of hidden) {
          await tx.update(techniques).set({ demoAssetId: id }).where(eq(techniques.id, push))
          const detail = await getTechniqueDetail(tx, actor, push)
          expect(detail.demoAsset).toBeNull()
          expect(detail.relations[0]?.target.summaryEn).toBe('Lens only')
          expect(detail.examples[0]?.annotation).toMatchObject({ startMs: 100, endMs: 700 })
          expect(JSON.stringify({ search, feed, detail, suggestions })).not.toContain(id)
        }
      }
      const owner = { ...web, userId: 'owner' }
      expect((await searchAssets(tx, owner)).totalCount).toBe(3)
      await tx.update(techniques).set({ demoAssetId: draft }).where(eq(techniques.id, push))
      expect((await getTechniqueDetail(tx, owner, push)).demoAsset?.id).toBe(draft)
      expect((await getDiscoverFeed(tx, { ...mcp, grantRevoked: true })).coldStart).toBe(true)
    }))

  it('balances the curated grid, fills sparse groups and excludes even the owner’s draft from team activity', () =>
    fixture(async (tx, app, login) => {
      const headers = { cookie: await login('owner') }
      const types = ['UI_MOTION', 'IMAGE', 'VIDEO'] as const
      await tx.insert(assets).values(types.flatMap((mediaType, i) =>
        Array.from({ length: i === 2 ? 1 : 10 }, (_, n) => ({
          ownerId: 'owner', mediaType, code: 'A-' + (100 + i * 10 + n), isFeatured: true, featuredRank: i * 10 + n,
        }))))
      await tx.update(assets).set({ updatedAt: new Date(Date.now() + 60_000) }).where(eq(assets.id, draft))
      const feed = await (await app.request('/api/v1/discover', { headers })).json() as Awaited<ReturnType<typeof getDiscoverFeed>>
      expect(feed.curatedAssets.map(row => row.mediaType)).toEqual([
        'VIDEO', 'IMAGE', 'UI_MOTION', 'VIDEO', 'IMAGE', 'UI_MOTION', 'VIDEO', 'IMAGE',
      ])
      expect(feed.curatedAssets.some(row => row.id === feed.heroAsset?.id)).toBe(false)
      expect(feed.recentActivity).toHaveLength(6)
      expect(feed.recentActivity.map(row => row.id)).not.toContain(draft)
      const sparse = await getDiscoverFeed(tx, mcp)
      expect(sparse.curatedAssets.map(row => row.mediaType)).toEqual([
        'VIDEO', 'IMAGE', 'UI_MOTION', 'VIDEO', 'IMAGE', 'UI_MOTION', 'IMAGE', 'UI_MOTION',
      ])
      const images = await getDiscoverFeed(tx, { ...web, userId: 'owner' }, 'IMAGE')
      expect(images.curatedAssets.map(row => row.mediaType)).toEqual(Array(8).fill('IMAGE'))
      expect(images.recentActivity.map(row => row.id)).not.toContain(draft)
    }))

  it.each(['curator', 'admin'] as const)('allows %s to list, approve, reject and merge proposals', role =>
    fixture(async (tx, app, login) => {
      const member = await login('member')
      const reviewer = await login(role)
      const root = '/api/v1/techniques/'
      const list = (cookie: string) => app.request(root + 'proposals', { headers: { cookie } })
      const propose = async (nameZh: string) => TechniqueDtoSchema.parse(await (await app.request(
        root + 'propose', json({ domainId: camera, nameZh }, member))).json())
      const first = await propose('慢推')
      const second = await propose('拉远')
      // PostgreSQL now() is constant inside this fixture's enclosing transaction.
      await tx.update(techniques).set({ createdAt: new Date(0) }).where(eq(techniques.id, first.id))
      const denied = await list(member)
      expect(denied.status).toBe(403)
      expect(await denied.json()).toMatchObject({ code: 'FORBIDDEN' })
      for (const action of ['approve', 'reject', 'merge']) {
        const body = action === 'merge' ? { targetId: push } : {}
        const res = await app.request(root + first.id + '/' + action, json(body, member))
        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ code: 'FORBIDDEN' })
      }
      const queue = async () => ProposedTechniquesResponseSchema.parse(await (await list(reviewer)).json())
      expect((await queue()).items.map(t => t.id)).toEqual([second.id, first.id])
      const review = (id: string, action: string, body = {}) => app.request(root + id + '/' + action, json(body, reviewer))
      expect(await (await review(first.id, 'approve')).json()).toMatchObject({ id: first.id, status: 'ACTIVE' })
      expect((await review(first.id, 'reject')).status).toBe(409)
      expect((await review(randomUUID(), 'reject')).status).toBe(404)
      const actor = { ...web, userId: role, role: role === 'admin' ? 'ADMIN' as const : 'CURATOR' as const }
      await expect(rejectTechnique(tx, actor, second.id, '')).rejects.toThrow()
      expect((await queue()).items.map(t => t.id)).toEqual([second.id])
      expect(await (await review(second.id, 'reject')).json()).toMatchObject({ id: second.id, status: 'DEPRECATED' })
      expect((await review(second.id, 'reject')).status).toBe(409)
      const third = await propose('慢速推镜')
      expect(await (await review(third.id, 'merge', { targetId: first.id })).json()).toMatchObject({ id: first.id })
      expect(await queue()).toEqual({ items: [] })
      const audit = await tx.select().from(auditLogs).where(eq(auditLogs.resourceId, second.id))
      expect(audit).toContainEqual(expect.objectContaining({
        action: 'TECHNIQUE_PROPOSE', actorUserId: role, details: { operation: 'reject' },
      }))
      expect(await tx.select().from(domainEvents).where(eq(domainEvents.resourceId, second.id))).toHaveLength(2)
    }))

  it('rejects members for approval and merge, rolls back on audit failure and merges both languages', () =>
    fixture(async (tx, app, login) => {
      const member = await login('member')
      const curator = await login('curator')
      const root = '/api/v1/techniques/'
      const proposal = await app.request(root + 'propose', json({ domainId: camera, nameZh: '推进', nameEn: 'Push in' }, member))
      expect(proposal.status).toBe(201)
      const { id, status } = TechniqueDtoSchema.parse(await proposal.json())
      expect(status).toBe('PROPOSED')
      const approve = root + id + '/approve'
      const input = { sourceId: push, targetId: id }
      expect((await app.request(approve, json({}, member))).status).toBe(403)
      expect((await app.request(approve, json({}, curator))).status).toBe(200)
      expect((await app.request(root + 'merge', json(input, member))).status).toBe(403)
      await expect(mergeTechnique(tx, { ...web, role: 'CURATOR', userId: 'curator' }, input, '')).rejects.toThrow()
      expect(await tx.select().from(annotations).where(eq(annotations.techniqueId, push))).toHaveLength(5)
      const response = await app.request(root + 'merge', json(input, curator))
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ aliasesZh: [phrase, '缓慢推镜'], aliasesEn: ['camera slowly moves closer', 'Slow dolly'] })
      const [source] = await tx.select().from(techniques).where(eq(techniques.id, push))
      expect(source).toMatchObject({ status: 'MERGED', mergedIntoId: id })
      const [target] = await tx.select().from(techniques).where(eq(techniques.id, id))
      expect(target?.approvedBy).toBe('curator')
      expect(target?.searchVector).toBeTruthy()
      expect(await tx.select().from(annotations).where(eq(annotations.techniqueId, id))).toHaveLength(5)
      expect(await tx.select().from(domainEvents).where(eq(domainEvents.type, 'TAXONOMY_CHANGED'))).toHaveLength(3)
      const audit = await tx.select().from(auditLogs).where(eq(auditLogs.resourceType, 'TECHNIQUE'))
      expect(audit.map(row => row.action)).toEqual(['TECHNIQUE_PROPOSE', 'TECHNIQUE_PROPOSE', 'TECHNIQUE_MERGE'])
    }))

  it('authenticates SSE, suppresses private frames and rejects disabled sessions', () =>
    fixture(async (tx, app, login) => {
      const url = '/api/v1/events'
      expect((await app.request(url)).status).toBe(401)
      const headers = { cookie: await login('member') }
      const response = await app.request(url, { headers })
      expect(response.headers.get('content-type')).toContain('text/event-stream')
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      expect(response.headers.get('x-accel-buffering')).toBe('no')
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
      try {
        expect((await reader.read()).value).toBe(': connected\n\n')
        for (const type of ['ASSET_CHANGED', 'CITATION_RECORDED'] as const) {
          await tx.insert(domainEvents).values({ type, resourceId: draft, occurredAt: sql`clock_timestamp()` })
        }
        const [event] = await tx.insert(domainEvents).values({ type: 'ASSET_CHANGED', resourceId: team,
          occurredAt: sql`clock_timestamp()` }).returning()
        const frame = (await reader.read()).value!
        expect(DomainEventSchema.parse(JSON.parse(frame.split('data: ')[1]!)))
          .toMatchObject({ id: event!.id, type: 'ASSET_CHANGED', resourceId: team })
      } finally { await reader.cancel() }
      await tx.update(users).set({ status: 'DISABLED', disabledAt: new Date() }).where(eq(users.id, web.userId))
      expect((await app.request(url, { headers })).status).toBe(403)
    }))
})

describe('discovery boundaries without PostgreSQL', () => {
  it('requires a current manager on every proposal operation before loading a technique', async () => {
    const lock = vi.fn(() => [web])
    const select = () => ({ from: () => ({ where: () => ({ for: lock }) }) })
    const db = { select, transaction: (fn: (tx: unknown) => unknown) => fn(db) } as unknown as GlimDb
    const app = createApp({ db, config, registerRoutes: registerTaxonomyRoutes })
    const resolve = vi.spyOn(middleware, 'resolveWebActor')
    try {
      for (const role of ['MEMBER', 'CURATOR', 'ADMIN'] as const) {
        resolve.mockResolvedValue({ ...web, role })
        for (const action of ['proposals', push + '/approve', push + '/reject', push + '/merge']) {
          const response = await app.request('/api/v1/techniques/' + action, action === 'proposals' ? {} :
            json(action.endsWith('/merge') ? { targetId: zoom } : {}))
          expect(response.status).toBe(403)
          expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' })
        }
      }
      expect(lock).toHaveBeenCalledTimes(8)
      expect(lock).toHaveBeenCalledWith('share')
    } finally { resolve.mockRestore() }
  })

  it('skips private SSE activity and checks identity again before delivery', async () => {
    const offline = createDb('postgresql://localhost/test')
    const resolve = vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue(web)
    const time = '2026-01-01T00:00:00.000Z'
    const own = randomUUID()
    const frames = [
      ['ASSET_CHANGED', draft], ['CITATION_RECORDED', draft], ['SETTINGS_CHANGED', null],
      ['USER_CHANGED', randomUUID()], ['GRANT_REVOKED', randomUUID()], ['TAXONOMY_CHANGED', zoom],
      ['ASSET_CHANGED', team], ['TAXONOMY_CHANGED', push], ['TAXONOMY_CHANGED', own], ['CITATION_RECORDED', team],
    ].map(([type, id]) => [randomUUID(), type, id, time, time])
    offline.$client.query = (async ({ text }: { text: string }) => {
      if (text.includes('clock_timestamp()')) return { rows: [[time]] }
      if (text.includes('from "domain_events"')) return { rows: frames }
      if (text.includes('from "assets"')) return { rows: [[team]] }
      if (text.includes('from "techniques"')) return { rows: [
        [push, 'ACTIVE', null], [own, 'PROPOSED', web.userId], [zoom, 'PROPOSED', 'other'],
      ] }
      return { rows: [] }
    }) as unknown as typeof offline.$client.query
    try {
      const app = createApp({ db: offline, config, registerRoutes: registerEventRoutes })
      const response = await app.request('/api/v1/events')
      expect(response.headers.get('x-accel-buffering')).toBe('no')
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      const reader = response.body!.getReader()
      const read = async () => new TextDecoder().decode((await reader.read()).value)
      try {
        expect(await read()).toBe(': connected\n\n')
        for (const [id, type, resourceId] of frames.slice(-4)) {
          const frame = await read()
          expect(frame).toMatch(/^id: [\da-f-]+\ndata: \{.+\}\n\n$/)
          expect(DomainEventSchema.parse(JSON.parse(frame.split('data: ')[1]!)))
            .toMatchObject({ id, type, resourceId, occurredAt: time })
        }
        expect(resolve).toHaveBeenCalledTimes(2)
      } finally { await reader.cancel() }
    } finally {
      resolve.mockRestore()
      await offline.$client.end()
    }
  })

  it('all entrypoints require a session and reject foreign origins before data access', async () => {
    const offline = createDb('postgresql://localhost/test')
    try {
      const app = createApp({ db: offline, config, registerRoutes(app, deps) {
        registerSearchRoutes(app, deps)
        registerEventRoutes(app, deps)
        registerTaxonomyRoutes(app, deps)
      } })
      for (const route of ['events', 'search', 'discover', 'taxonomy', 'techniques/search', 'techniques/' + push,
        'techniques/proposals', 'techniques/propose', 'techniques/merge', 'techniques/' + push + '/approve',
        'techniques/' + push + '/reject', 'techniques/' + push + '/merge']) {
        const method = /propose|merge|approve|reject/.test(route) ? 'POST' : 'GET'
        const path = '/api/v1/' + route
        const response = await app.request(path, { method, headers: { origin: config.appOrigin } })
        expect(response.status, path).toBe(401)
        expect(response.headers.get('cache-control')).toBe('private, no-store')
        const denied = await app.request(path, { method, headers: { Origin: 'https://other.example.org' } })
        expect(denied.status, path).toBe(403)
      }
    } finally { await offline.$client.end() }
  })

  it('binds query text and emits the catalog predicate for every asset result and aggregate', async () => {
    const offline = createDb('postgresql://localhost/test')
    const statements: string[] = []
    const input = "push' | !(camera):*"
    offline.$client.query = (async ({ text }: { text: string }) => {
      statements.push(text)
      return { rows: [] }
    }) as unknown as typeof offline.$client.query
    try {
      await searchAssets(offline, mcp, { query: input, techniqueIds: [push], domains: ['lighting'] })
      await getSearchSuggestions(offline, mcp, input)
      await getDiscoverFeed(offline, mcp)
      const queries = statements.filter(query => query.includes('from "assets"'))
      expect(queries).toHaveLength(8)
      expect(queries.find(q => q.includes('row_number() over'))).toContain('partition by "assets"."media_type"')
      const recent = queries.find(q => q.includes('order by "assets"."updated_at" desc'))
      expect(recent).toMatch(/and "assets"\."space_type" = \$\d+\) order by/)
      for (const query of queries) {
        expect(query).not.toContain(input)
        expect(query).toContain('"assets"."status" = \'ACTIVE\'')
        expect(query).toContain('"assets"."license_type" <> \'CONFIDENTIAL\'')
        expect(query).toContain('"spaces"."embargo_until"')
        expect(query).not.toContain('PERSONAL_DRAFT')
      }
      expect(queries[0]).toContain('"annotations"."asset_id" = "assets"."id"')
      expect(queries[0]).toContain("to_tsquery('simple', $")
      expect(queries[0]).toContain('case when "assets"."search_vector" @@')
      expect(queries[0]).toContain('ts_rank_cd')
      expect(queries[0]).toContain('"assets"."search_tokens" like')
      expect(queries[0]).toContain('= any(array(select u.id from assets u')
      expect(queries[0]).not.toMatch(/\bunion\b/i)
    } finally { await offline.$client.end() }
  })
})
