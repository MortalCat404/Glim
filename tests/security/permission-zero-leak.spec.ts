import { randomUUID } from 'node:crypto'
import {
  CompleteUploadResponseSchema, CompilePromptResponseSchema, DomainEventSchema, MCP_TOOL_SCHEMAS,
  type AssetPolicyTarget, type McpActorContext, type McpToolName, type WebActorContext,
} from '@glim/contracts'
import { policyService } from '@glim/core/policy'
import {
  annotations, assets, citations, collectionItems, collections, domainEvents, domains, spaceMembers, spaces, techniques,
} from '@glim/db'
import { and, eq, inArray } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { json, responseBody, useHarness, type McpSession } from './helpers.js'

const spaceId = randomUUID()
const embargoUntil = new Date(Date.now() + 86_400_000)
const collectionId = randomUUID()
const shared = randomUUID()
const draftDemo = randomUUID()

function canary(code: number, label: string, spaceType: AssetPolicyTarget['spaceType'] = 'TEAM_PUBLIC',
  licenseType: AssetPolicyTarget['licenseType'] = 'INTERNAL_ORIGINAL') {
  return {
    id: randomUUID(), code: 'A-' + code, title: `CANARY_${label}_${code}`, spaceType, licenseType,
    spaceId: spaceType === 'PROJECT_SPACE' ? spaceId : null,
  }
}

const secret = canary(991, 'CONFIDENTIAL', 'TEAM_PUBLIC', 'CONFIDENTIAL')
const draft = canary(992, 'ALICE_DRAFT', 'PERSONAL_DRAFT')
const sealed = canary(993, 'EMBARGOED_SPACE', 'PROJECT_SPACE')
const archived = canary(994, 'ARCHIVED')
const control = canary(995, 'PUBLIC_OK', 'TEAM_PUBLIC', 'EXTERNAL_INSPIRATION')
const privateSecret = canary(996, 'PRIVATE_SECRET', 'PERSONAL_DRAFT', 'CONFIDENTIAL')
const bobReference = canary(997, 'BOB_REFERENCE')
const examples = [secret, draft, sealed, archived, control]
const webHidden = [draft, sealed, archived, privateSecret]
const mcpHidden = [secret, ...webHidden]

function noLeaks(body: unknown, hidden = webHidden) {
  const wire = JSON.stringify(body)
  for (const { id, code, title } of hidden) {
    expect(wire.toLowerCase()).not.toContain(id)
    expect(wire.toLowerCase()).not.toContain(title.toLowerCase())
    // Codes are uppercase. Avoid treating a random UUID fragment as an asset code.
    expect(wire).not.toContain(code)
  }
}

const prompt = (...ids: string[]) => ({
  items: ids.map(assetId => ({ assetId })), purpose: 'Study lighting', target: 'IMAGE_GEN', locale: 'en',
})

it('keeps Web visibility, prompt export, agent citation and inbox editing separate', () => {
  const bob: WebActorContext = { type: 'web', role: 'MEMBER', userId: 'bob', status: 'ACTIVE', projectSpaceIds: [] }
  const alice: McpActorContext = {
    ...bob, userId: 'alice', type: 'mcp', projectSpaceIds: [spaceId], grantId: randomUUID(),
    grantRevoked: false, grantExpiresAt: null, allowConfidentialRead: false,
    scopes: ['glim:read', 'glim:cite', 'glim:inbox:write'],
  }
  function target(row: typeof secret): AssetPolicyTarget {
    return { ...row, ownerId: 'alice', status: row === archived ? 'ARCHIVED' : 'ACTIVE',
      spaceEmbargoUntil: row.spaceId ? embargoUntil.toISOString() : null }
  }
  for (const row of webHidden) expect(policyService.evaluateAsset(bob, target(row)).capabilities.canView).toBe(false)
  expect(policyService.evaluateAsset(bob, target(secret)).capabilities).toMatchObject({
    canView: true, canExportPrompt: false, canSendToCloudAI: false,
  })
  for (const row of mcpHidden) {
    expect(policyService.evaluateAsset(alice, target(row)).capabilities.canExportPrompt).toBe(false)
    expect(policyService.canCiteAsset(alice, target(row)).allowed).toBe(false)
  }
  expect(policyService.canUseMcpInboxOnAsset(alice, target(draft)).allowed).toBe(true)
  expect(policyService.canUseMcpInboxOnAsset({ ...alice, userId: 'bob' }, target(draft)))
    .toEqual({ allowed: false, code: 'FORBIDDEN' })
  expect(policyService.evaluateAsset(alice, target(control)).requiresInspirationGuardrail).toBe(true)
})

describe.skipIf(!process.env.DATABASE_URL)('permission-first responses on PostgreSQL 17', () => {
  const h = useHarness()
  let aliceMcp: McpSession
  let bobMcp: McpSession
  beforeAll(async () => {
    const { db, alice, bob, curator, grant } = h()
    await db.insert(spaces).values({ id: spaceId, slug: 'sealed', name: 'Sealed', type: 'PROJECT_SPACE', embargoUntil })
    await db.insert(spaceMembers).values({ spaceId, userId: alice.id })
    await db.insert(assets).values([...examples, privateSecret, bobReference].map(row => ({
      ...row, ownerId: row === bobReference ? bob.id : alice.id, mediaType: 'IMAGE' as const,
      processState: 'READY' as const, whySaved: row.title, isFeatured: true,
      ...(row === archived && { status: 'ARCHIVED' as const, archivedAt: new Date(), archiveReason: 'Replaced' }),
    })))
    const domainId = randomUUID()
    await db.insert(domains).values({ id: domainId, slug: 'lighting', nameZh: '打光', nameEn: 'Lighting' })
    await db.insert(techniques).values([
      { id: shared, domainId, code: 'T-1', nameEn: 'Rim light', nameZh: '轮廓光', demoAssetId: secret.id },
      { id: draftDemo, domainId, code: 'T-2', nameEn: 'Fill light', nameZh: '补光', demoAssetId: draft.id },
    ])
    await db.insert(annotations).values(examples.map(row => ({
      assetId: row.id, techniqueId: shared, state: 'CONFIRMED' as const, note: row.title, confirmedBy: curator.id,
    })))
    await db.insert(collections).values({ id: collectionId, name: 'Reference', ownerId: alice.id, isShared: true })
    await db.insert(collectionItems).values(examples.map((row, sortOrder) => ({
      collectionId, assetId: row.id, addedBy: alice.id, sortOrder, note: row.title,
    })))
    aliceMcp = await grant(alice.cookie, 'glim:read glim:cite glim:inbox:write')
    bobMcp = await grant(bob.cookie, 'glim:inbox:write')
  }, 30_000)

  async function web(path: string) {
    const { cookie } = h().bob
    const body = await responseBody(await h().app.request('/api/v1/' + path, { headers: { cookie } }))
    noLeaks(body)
    return body
  }

  async function tool(session: McpSession, name: McpToolName, args: Record<string, unknown> = {}, denied?: string) {
    const result = await session.client.callTool({ name, arguments: args })
    noLeaks(result, mcpHidden)
    if (denied) {
      expect(result.isError, name).toBe(true)
      expect(result.content).toEqual([{ type: 'text', text: denied }])
      expect(result.structuredContent).toBeUndefined()
      return
    }
    expect(result.isError, name).not.toBe(true)
    const output = MCP_TOOL_SCHEMAS[name].output.parse(result.structuredContent)
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(output) }])
    return output
  }

  it.each(webHidden)('hides $title from search results and totals', async row => {
    if (row.id !== archived.id) {
      const { app, alice } = h()
      const own = await app.request('/api/v1/search?q=' + row.title, { headers: { cookie: alice.cookie } })
      expect(await responseBody(own)).toMatchObject({ items: [{ id: row.id }], totalCount: 1 })
    }
    expect(await web('search?q=' + row.title)).toMatchObject({ items: [], totalCount: 0, nextCursor: null })
  })

  it('finds both team controls but gives Bob no export capability for confidential content', async () => {
    for (const row of [secret, control]) {
      expect(await web('search?q=' + row.title)).toMatchObject({ totalCount: 1, items: [{ id: row.id, title: row.title }] })
    }
    expect(await web('assets/' + secret.id)).toMatchObject({
      markdownSpec: null, capabilities: { canView: true, canExportPrompt: false },
    })
    const { app, bob } = h()
    const md = await app.request('/api/v1/assets/' + secret.id + '.md', { headers: { cookie: bob.cookie } })
    expect(await responseBody(md, 403)).toMatchObject({ code: 'CONFIDENTIAL_BLOCKED' })
    expect(await web('discover')).toMatchObject({
      coldStart: false, highFrequencyTechniques: [{ id: shared, frequency: 2 }],
      recentActivity: expect.arrayContaining([expect.objectContaining({ id: control.id })]),
    })
  })

  it('filters demos, raw foreign keys, examples and taxonomy projections for each actor', async () => {
    expect(await web('techniques/' + draftDemo)).toMatchObject({ demoAsset: null, technique: { demoAssetId: null } })
    const detail = await web('techniques/' + shared)
    expect(detail).toMatchObject({ demoAsset: { id: secret.id }, examples: expect.arrayContaining([
      expect.objectContaining({ asset: expect.objectContaining({ id: control.id }) }),
      expect.objectContaining({ asset: expect.objectContaining({ id: secret.id }) }),
    ]) })
    await web('taxonomy')
    await tool(aliceMcp, 'list_taxonomy')
    await tool(aliceMcp, 'search_techniques', { query: 'light' })
    for (const techniqueId of [shared, draftDemo]) {
      expect(await tool(aliceMcp, 'get_technique', { techniqueId }))
        .toMatchObject({ demoAsset: null, technique: { id: techniqueId, demoAssetId: null } })
    }
  })

  it('counts filtered picks without returning any hidden codes or identifiers', async () => {
    const codes = [control, draft, sealed, archived].map(row => row.code)
    expect(await web('picks/resolve?pick=' + codes.join(','))).toEqual({
      items: [{ assetId: control.id, code: control.code }], filteredCount: 3,
    })
  })

  it('recounts shared collections and closes sort-order gaps after filtering', async () => {
    expect(await web('collections/' + collectionId)).toMatchObject({
      collection: { isShared: true, itemCount: 2 },
      items: [{ assetId: secret.id, sortOrder: 0 }, { assetId: control.id, sortOrder: 1 }],
    })
    expect(await web('collections')).toMatchObject([{ id: collectionId, itemCount: 2 }])
  })

  it('distinguishes a visible confidential item from a hidden one without an existence oracle', async () => {
    const { app, bob } = h()
    const compile = (...ids: string[]) => app.request('/api/v1/prompts/compile', json(bob.cookie, prompt(...ids)))
    const denied = await responseBody(await compile(secret.id), 403)
    expect(denied).toMatchObject({ code: 'CONFIDENTIAL_BLOCKED' })
    noLeaks(denied, mcpHidden)
    for (const ids of [[privateSecret.id], [randomUUID()], [secret.id, privateSecret.id], [draft.id], [sealed.id]]) {
      const missing = await responseBody(await compile(...ids), 404)
      expect(missing).toEqual({ code: 'NOT_FOUND', message: 'NOT_FOUND', requestId: expect.any(String) })
      noLeaks(missing, mcpHidden)
    }
    const result = CompilePromptResponseSchema.parse(await responseBody(await compile(bobReference.id, control.id)))
    noLeaks(result, mcpHidden)
    expect(result.prompt).toContain('Inspiration only')
    expect(result.skeleton.doNotBorrow).toContain('Inspiration only')
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'INSPIRATION_GUARDRAIL' }))
  })

  it('allows the public control through all four catalog tools', async () => {
    const assetId = control.id
    expect(await tool(aliceMcp, 'search_assets', { techniqueIds: [shared] })).toMatchObject({ items: [{ id: assetId }] })
    expect(await tool(aliceMcp, 'get_asset', { assetId })).toMatchObject({ asset: { id: assetId } })
    expect(await tool(aliceMcp, 'compose_reference_prompt', prompt(assetId)))
      .toMatchObject({ prompt: expect.stringContaining('Inspiration only') })
    expect(await tool(aliceMcp, 'record_citation', { assetId, idempotencyKey: randomUUID() })).toMatchObject({ assetId })
  })

  it('checks visibility before classifying a Web citation', async () => {
    const { app, bob } = h()
    const cite = (assetId: string) => app.request('/api/v1/citations', json(bob.cookie, {
      assetId, source: 'WEB_COPY', idempotencyKey: randomUUID(),
    }))
    for (const assetId of [...webHidden.map(row => row.id), randomUUID()]) {
      expect(await responseBody(await cite(assetId), 404))
        .toEqual({ code: 'NOT_FOUND', message: 'NOT_FOUND', requestId: expect.any(String) })
    }
    expect(await responseBody(await cite(secret.id), 403)).toMatchObject({ code: 'CONFIDENTIAL_BLOCKED' })
  })

  it.each(mcpHidden)('does not let Alice use catalog tools on $title', async row => {
    const assetId = row.id
    expect(await tool(aliceMcp, 'search_assets', { query: row.title })).toEqual({ items: [], nextCursor: null })
    await tool(aliceMcp, 'get_asset', { assetId }, 'NOT_FOUND')
    await tool(aliceMcp, 'compose_reference_prompt', prompt(assetId), 'NOT_FOUND')
    await tool(aliceMcp, 'record_citation', { assetId, idempotencyKey: randomUUID() }, 'NOT_FOUND')
    expect(await h().db.select().from(citations).where(eq(citations.assetId, assetId))).toHaveLength(0)
  })

  it('blocks cross-user inbox access without adding annotations', async () => {
    expect(await tool(bobMcp, 'list_inbox')).toEqual({ items: [], nextCursor: null })
    const suggestion = { techniqueId: draftDemo, scopeType: 'WHOLE', confidence: 0.8 }
    const result = await bobMcp.client.callTool({
      name: 'suggest_annotations', arguments: { assetId: draft.id, annotations: [suggestion] },
    })
    noLeaks(result, mcpHidden)
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: 'NOT_FOUND' }])
    expect(await h().db.select().from(annotations).where(eq(annotations.assetId, draft.id)))
      .toMatchObject([{ techniqueId: shared, state: 'CONFIRMED' }])
  })

  it('rejects confidential draft submission', async () => {
    await tool(aliceMcp, 'submit_draft', {
      motionCode: 'export default function Demo() { return null }', title: 'Restricted', licenseType: 'CONFIDENTIAL',
    }, 'CONFIDENTIAL_BLOCKED')
  })

  it('suppresses the entire draft SSE frame and delivers the next public change intact', async () => {
    const { db, app, alice, bob } = h()
    const cursor = randomUUID()
    await db.insert(domainEvents).values({ id: cursor, type: 'ASSET_CHANGED', resourceId: control.id })
    // Replay two committed changes without reindexing the search fixtures.
    async function capture(spaceType: 'PERSONAL_DRAFT' | 'TEAM_PUBLIC') {
      const created = await app.request('/api/v1/assets', json(alice.cookie, {
        spaceType, title: 'Event test', motionCode: 'export default function Demo() { return null }',
      }))
      return CompleteUploadResponseSchema.parse(await responseBody(created, 201)).asset.id
    }
    const privateId = await capture('PERSONAL_DRAFT')
    const publicId = await capture('TEAM_PUBLIC')
    const rows = await db.select().from(domainEvents).where(and(eq(domainEvents.type, 'ASSET_CHANGED'),
      inArray(domainEvents.resourceId, [privateId, publicId]))).orderBy(domainEvents.occurredAt)
    expect(rows.map(row => row.resourceId)).toEqual([privateId, publicId])
    const hidden = rows[0]!.id
    const visible = rows[1]!.id
    const stop = new AbortController()
    const response = await app.request('/api/v1/events', {
      headers: { cookie: bob.cookie, 'Last-Event-ID': cursor }, signal: stop.signal,
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
    const timer = setTimeout(() => stop.abort(), 4000)
    try {
      let frames = ''
      while (!frames.includes('id: ' + visible + '\n') || !frames.endsWith('\n\n')) {
        const chunk = await reader.read()
        if (chunk.done) break
        frames += chunk.value
      }
      noLeaks(frames)
      expect(frames).not.toContain(privateId)
      expect(frames).not.toContain(hidden)
      const hints = frames.split('\n').filter(line => line.startsWith('data: '))
        .map(line => DomainEventSchema.parse(JSON.parse(line.slice(6))))
      expect(hints).toMatchObject([
        { id: visible, type: 'ASSET_CHANGED', resourceId: publicId },
      ])
    } finally {
      clearTimeout(timer)
      stop.abort()
      await reader.cancel()
    }
  }, 8000)
})
