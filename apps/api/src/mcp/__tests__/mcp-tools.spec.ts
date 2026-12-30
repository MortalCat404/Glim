import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  MCP_TOOL_SCHEMAS, MCP_TOOL_SCOPES, McpToolNameSchema, UserDtoSchema,
  type McpActorContext, type McpToolName, type McpToolOutput,
} from '@glim/contracts'
import {
  agentGrants, annotations, assets, auditLogs, citations, createDb, domains, spaces, techniques, users, type GlimDb,
} from '@glim/db'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createApp, type ApiApp, type ApiDeps } from '../../app.js'
import { newToken } from '../../auth/common.js'
import { bootstrapAdmin } from '../../cli/bootstrap-admin.js'
import { registerMcpClient } from '../clients.js'
import { handleMcp } from '../routes.js'
import { invokeTool } from '../tools/index.js'

const origin = 'https://glim.example.org'
const config = { appOrigin: origin, authSecret: newToken() }
const resource = origin + '/mcp'
const redirectUri = 'http://127.0.0.1:44123/callback'
const clientId = 'glim-tools'
const json = (data: unknown, cookie = ''): RequestInit => ({
  method: 'POST', headers: { origin, cookie, 'content-type': 'application/json' }, body: JSON.stringify(data),
})

async function connect(dispatch: (request: Request) => Promise<Response>, token: string) {
  const client = new Client({ name: 'glim-integration', version: '1.0.0' })
  const statuses: number[] = []
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
    authProvider: { token: async () => token },
    fetch: async (url, init) => {
      const response = await dispatch(new Request(url, init))
      statuses.push(response.status)
      return response
    },
  }))
  return { client, statuses }
}

async function list(client: Client) {
  const { tools } = await client.listTools()
  expect(tools.map(t => t.name).sort()).toEqual([...McpToolNameSchema.options].sort())
  const writes = new Set<McpToolName>(['record_citation', 'submit_draft', 'suggest_annotations'])
  for (const tool of tools) {
    const name = McpToolNameSchema.parse(tool.name)
    expect(tool.description).toContain(MCP_TOOL_SCOPES[name])
    expect(tool.annotations).toEqual({
      readOnlyHint: !writes.has(name),
      destructiveHint: false,
      idempotentHint: name === 'record_citation' || !writes.has(name),
      openWorldHint: false,
    })
    expect(tool.inputSchema.type).toBe('object')
    expect(tool.outputSchema?.type).toBe('object')
    expect(Object.keys(tool.inputSchema.properties ?? {}).sort()).toEqual(Object.keys(MCP_TOOL_SCHEMAS[name].input.shape).sort())
  }
}

async function success<K extends McpToolName>(client: Client, name: K, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args })
  expect(result.isError, name).not.toBe(true)
  const output = MCP_TOOL_SCHEMAS[name].output.parse(result.structuredContent) as McpToolOutput<K>
  expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(output) }])
  return output
}

async function failure(client: Client, name: McpToolName, args: Record<string, unknown>, code?: string) {
  const result = await client.callTool({ name, arguments: args })
  expect(result.isError, name).toBe(true)
  if (code) expect(result.content[0]).toEqual({ type: 'text', text: code })
  return result
}

it('negotiates all schemas with the v2 client, enforces scopes before input and sends both output forms offline', async () => {
  const actor: McpActorContext = {
    userId: 'reader', type: 'mcp', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [],
    scopes: ['glim:read'], grantId: randomUUID(), grantExpiresAt: null, grantRevoked: false, allowConfidentialRead: false,
  }
  const logs: (typeof auditLogs.$inferInsert)[] = []
  const touchedGrants: number[] = []
  const db = {
    transaction: (run: (tx: GlimDb) => unknown) => run(db),
    select: () => ({ from: () => ({ where() { return this }, orderBy: () => [] }) }),
    update: () => ({ set: () => ({ where: async () => { touchedGrants.push(1); return [] } }) }),
    insert: () => ({ values: (row: typeof auditLogs.$inferInsert) => {
      logs.push(row)
      return { returning: () => [{ ...row, createdAt: new Date(), id: randomUUID() }] }
    } }),
  } as unknown as GlimDb
  const { client } = await connect(async req => req.method === 'POST'
    ? handleMcp(req, actor, { db, config, requestId: randomUUID() }) : new Response(null, { status: 405 }), newToken())
  try {
    await list(client)
    expect((await success(client, 'list_taxonomy')).domains).toHaveLength(11)
    await failure(client, 'get_asset', { assetId: 'invalid' }, 'VALIDATION_ERROR')
    for (const name of ['submit_draft', 'record_citation', 'list_inbox', 'suggest_annotations'] as const) {
      await failure(client, name, { unexpected: true }, 'INSUFFICIENT_SCOPE')
    }
    expect(logs.map(row => row.outcome)).toEqual(['SUCCESS', 'FAILED', 'DENIED', 'DENIED', 'DENIED', 'DENIED'])
    const writer = { ...actor, scopes: ['glim:inbox:write'] } satisfies McpActorContext
    for (const sourceUrl of ['http://localhost/x', 'http://127.0.0.1/secret', 'file:///private']) {
      const result = await invokeTool(writer, { name: 'submit_draft', arguments: { sourceUrl } },
        { db, config, requestId: randomUUID() })
      expect(result).toMatchObject({ isError: true, content: [{ text: 'SSRF_BLOCKED' }] })
      expect(logs.at(-1)).toMatchObject({ tool: 'submit_draft', outcome: 'DENIED', errorCode: 'SSRF_BLOCKED' })
    }
    expect(touchedGrants).toHaveLength(1)
  } finally { await client.close() }
})

it.each(['GRANT_REVOKED', 'GRANT_EXPIRED', 'ACCOUNT_DISABLED'])(
  'audits one bounded tools/call denial for %s and preserves the ping contract', async code => {
    const logs: (typeof auditLogs.$inferInsert)[] = []
    const db = {
      insert: () => ({ values: (row: typeof auditLogs.$inferInsert) => {
        logs.push(row)
        return { returning: () => [{ ...row, createdAt: new Date(), id: randomUUID() }] }
      } }),
      select: () => ({ from: () => ({
        innerJoin() { return this },
        where: () => [{
          user: { status: code === 'ACCOUNT_DISABLED' ? 'DISABLED' : 'ACTIVE' },
          grant: { revokedAt: code === 'GRANT_REVOKED' ? new Date() : null }, expired: code === 'GRANT_EXPIRED',
          access: { issuer: origin, resources: [resource] },
        }],
      }) }),
    } as unknown as GlimDb
    const app = createApp({ db, config, auth: {} as ApiDeps['auth'] })
    const token = newToken()
    for (const [method, name] of [['tools/call', 'list_taxonomy'], ['tools/call', token], ['ping', 'ignored']]) {
      const response = await app.request(resource, {
        method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { name, arguments: { secret: token } } }),
      })
      expect(response.status).toBe(method === 'tools/call' ? 401 : 403)
      expect(await response.json()).toMatchObject({ code })
      if (method === 'tools/call') {
        expect(logs.at(-1)).toMatchObject({
          requestId: response.headers.get('X-Request-Id'), action: 'MCP_TOOL_CALL', actorType: 'mcp',
          errorCode: code, outcome: 'DENIED',
        })
      }
      expect(response.headers.get('www-authenticate')).toContain('resource_metadata')
    }
    expect(logs.map(log => log.tool)).toEqual(['list_taxonomy', undefined])
    expect(JSON.stringify(logs)).not.toContain(token)
  })

it('returns the same missing response for hidden references and audits the specific reason offline', async () => {
  const actor: McpActorContext = {
    userId: 'owner', type: 'mcp', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [],
    scopes: ['glim:read', 'glim:cite', 'glim:inbox:write'], grantId: randomUUID(), grantExpiresAt: null,
    grantRevoked: false, allowConfidentialRead: false,
  }
  const assetId = randomUUID()
  const logs: (typeof auditLogs.$inferInsert)[] = []
  for (const [change, auditCode] of [
    [{ licenseType: 'CONFIDENTIAL' }, 'CONFIDENTIAL_BLOCKED'],
    [{ status: 'ARCHIVED' }, 'ASSET_ARCHIVED'],
    [{ spaceType: 'PERSONAL_DRAFT' }, 'FORBIDDEN'],
    [{ spaceType: 'PROJECT_SPACE', spaceId: randomUUID(), embargo: new Date(Date.now() + 60_000) }, 'FORBIDDEN'],
    [null, 'NOT_FOUND'],
  ] as const) {
    const asset = { id: assetId, ownerId: actor.userId, spaceType: 'TEAM_PUBLIC', spaceId: null,
      status: 'ACTIVE', licenseType: 'COMMERCIAL', embargo: null }
    const rows = change ? [{ ...asset, ...change }] : []
    const q = { from: () => q, leftJoin: () => q, where: () => q, orderBy: () => q, for: () => rows }
    const db = {
      transaction: (run: (tx: GlimDb) => unknown) => run(db), select: () => q,
      insert: () => ({ values: (row: typeof auditLogs.$inferInsert) => {
        logs.push(row)
        return { returning: () => [{ ...row, createdAt: new Date(), id: randomUUID() }] }
      } }),
    } as unknown as GlimDb
    for (const [name, args] of [
      ['compose_reference_prompt', { items: [{ assetId }], purpose: 'Study', target: 'IMAGE_GEN' }],
      ['record_citation', { assetId, idempotencyKey: randomUUID() }],
    ] as const) {
      const requestId = randomUUID()
      const result = await invokeTool(actor, { name, arguments: args }, { db, config, requestId })
      expect(result).toEqual({ isError: true, content: [{ type: 'text', text: 'NOT_FOUND' }] })
      expect(logs.at(-1)).toMatchObject({ requestId, tool: name, outcome: 'DENIED', errorCode: auditCode })
    }
  }
})

describe.skipIf(!process.env.DATABASE_URL)('Remote MCP v2 with real PG17, signed consent and PKCE', () => {
  const schema = 'glim_tools_' + randomUUID().replaceAll('-', '')
  const publicId = randomUUID()
  const confidentialId = randomUUID()
  const archivedId = randomUUID()
  const draftId = randomUUID()
  const techniqueId = randomUUID()
  const otherId = randomUUID()
  let db: ReturnType<typeof createDb>
  let app: ApiApp
  let userId: string
  let cookie: string
  let reader: Client
  let full: Client
  let statuses: number[]

  async function authorize(scope: string) {
    const verifier = newToken()
    const state = newToken()
    const query = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code', resource, scope, state,
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      prompt: 'consent',
    })
    const redirect = z.object({ url: z.string() })
    const approval = await app.request('/api/auth/oauth2/authorize?' + query, { headers: { cookie, accept: 'application/json' } })
    expect(approval.status).toBe(200)
    const consent = new URL(redirect.parse(await approval.json()).url, origin)
    const approved = await app.request('/api/auth/oauth2/consent',
      json({ accept: true, oauth_query: consent.search.slice(1) }, cookie))
    const callback = new URL(redirect.parse(await approved.json()).url)
    expect(callback.searchParams.get('state')).toBe(state)
    const exchange = await app.request('/api/auth/oauth2/token', {
      method: 'POST', body: new URLSearchParams({
        grant_type: 'authorization_code', client_id: clientId, redirect_uri: redirectUri, resource,
        code: z.string().parse(callback.searchParams.get('code')), code_verifier: verifier,
      }),
    })
    expect(exchange.status).toBe(200)
    const { access_token } = z.object({ access_token: z.string() }).parse(await exchange.json())
    return connect(async req => app.request(req), access_token)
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
    app = createApp({ db, config })
    await registerMcpClient(db, origin, { clientId, name: 'Test client', redirectUris: [redirectUri] })
    const email = randomUUID() + '@example.org'
    const link = await bootstrapAdmin(db, origin, email)
    const accepted = await app.request('/api/v1/auth/accept-invite',
      json({ email, password: newToken(), name: 'Reader', token: link.split('/').pop() }))
    userId = UserDtoSchema.parse(await accepted.json()).id
    cookie = accepted.headers.getSetCookie()[0]!.split(';')[0]!
    await db.insert(users).values({ id: otherId, name: 'Other', email: randomUUID() + '@example.org' })
    await db.insert(assets).values([
      { id: publicId, ownerId: userId, code: 'A-101', title: 'Luminous', mediaType: 'IMAGE', processState: 'READY' },
      { id: confidentialId, ownerId: userId, code: 'A-102', title: 'Hidden secret', mediaType: 'IMAGE', licenseType: 'CONFIDENTIAL' },
      { id: draftId, ownerId: otherId, code: 'A-103', title: 'Hidden draft', mediaType: 'IMAGE', spaceType: 'PERSONAL_DRAFT' },
      { id: archivedId, ownerId: userId, code: 'A-104', title: 'Hidden archive', mediaType: 'IMAGE',
        status: 'ARCHIVED', archivedAt: new Date(), archiveReason: 'superseded' },
    ])
    const domainId = randomUUID()
    await db.insert(domains).values({ id: domainId, slug: 'lighting', nameZh: '打光', nameEn: 'Lighting' })
    await db.insert(techniques).values({ id: techniqueId, code: 'T-101', domainId, nameZh: '边缘光',
      nameEn: 'Rim light', demoAssetId: publicId })
    await db.insert(annotations).values({ assetId: publicId, techniqueId, state: 'CONFIRMED' })
    reader = (await authorize('glim:read offline_access')).client
    const authorized = await authorize('glim:read glim:cite glim:inbox:write offline_access')
    full = authorized.client
    statuses = authorized.statuses
  }, 30_000)

  afterAll(async () => {
    await Promise.all([reader?.close(), full?.close()])
    if (db) {
      try { await db.$client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`) }
      finally { await db.$client.end() }
    }
  })

  const prompt = (assetId: string) => ({ items: [{ assetId }], purpose: 'Study light', target: 'IMAGE_GEN' })
  const draft = { motionCode: 'element.animate([{opacity:0},{opacity:1}], 300)', title: 'My draft' }
  const suggestions = [{ techniqueId, scopeType: 'WHOLE', confidence: 0.8 }]

  it('executes six reads, rejects all four other tools on a read-only grant, and hides archived targets', async () => {
    await list(reader)
    expect((await success(reader, 'list_taxonomy')).techniques[0]?.id).toBe(techniqueId)
    expect((await success(reader, 'search_techniques', { query: 'Rim light' })).items[0]?.id).toBe(techniqueId)
    expect((await success(reader, 'get_technique', { techniqueId })).demoAsset?.id).toBe(publicId)
    expect((await success(reader, 'search_assets')).items.map(a => a.id)).toEqual([publicId])
    expect((await success(reader, 'get_asset', { assetId: publicId })).markdown).toContain('A-101')
    expect((await success(reader, 'compose_reference_prompt', prompt(publicId))).prompt).toContain('A-101')
    await failure(reader, 'record_citation', { assetId: publicId, idempotencyKey: 'use' }, 'INSUFFICIENT_SCOPE')
    await failure(reader, 'submit_draft', draft, 'INSUFFICIENT_SCOPE')
    await failure(reader, 'list_inbox', {}, 'INSUFFICIENT_SCOPE')
    await failure(reader, 'suggest_annotations', { assetId: draftId, annotations: suggestions }, 'INSUFFICIENT_SCOPE')
    const result = await failure(reader, 'get_asset', { assetId: archivedId }, 'NOT_FOUND')
    expect(result.structuredContent).toBeUndefined()
    expect(result.content).toEqual([{ type: 'text', text: 'NOT_FOUND' }])
  })

  it('binds idempotent citations to the grant and restricts draft suggestions to the caller', async () => {
    await list(full)
    const citation = { assetId: publicId, idempotencyKey: 'reference-use-1', target: 'IMAGE_GEN' }
    const result = await success(full, 'record_citation', citation)
    expect(await success(full, 'record_citation', citation)).toEqual(result)
    const saved = await db.select().from(citations).where(eq(citations.assetId, publicId))
    expect(saved).toMatchObject([{ id: result.id, userId, grantId: result.grantId, source: 'MCP_AGENT' }])
    const sourceUrl = 'https://cdn.example.org/clips/sample.mp4?X-Amz-Signature=deadbeef&token=secret123#frag'
    const own = await success(full, 'submit_draft', { ...draft, sourceUrl, annotations: suggestions })
    expect(own.annotations[0]?.state).toBe('AI')
    const inbox = await success(full, 'list_inbox')
    expect(inbox.items).toMatchObject([{ id: own.assetId, sourceUrl: 'https://cdn.example.org/clips/sample.mp4' }])
    expect(JSON.stringify([own, inbox])).not.toMatch(/deadbeef|secret123|X-Amz-Signature|#frag/)
    const suggested = await success(full, 'suggest_annotations', { assetId: own.assetId, annotations: suggestions })
    expect(suggested.annotations[0]?.state).toBe('AI')
    await failure(full, 'submit_draft', { ...draft, licenseType: 'CONFIDENTIAL' }, 'CONFIDENTIAL_BLOCKED')
    await failure(full, 'suggest_annotations', { assetId: draftId, annotations: suggestions })
    expect(await db.select().from(annotations).where(eq(annotations.assetId, draftId))).toHaveLength(0)
    expect((await success(full, 'search_assets')).items.map(a => a.id)).toEqual([publicId])
    for (const assetId of [draftId, confidentialId, own.assetId, archivedId, randomUUID()]) {
      const detail = await failure(full, 'get_asset', { assetId }, 'NOT_FOUND')
      const compiled = await failure(full, 'compose_reference_prompt', prompt(assetId), 'NOT_FOUND')
      await failure(full, 'record_citation', { assetId, idempotencyKey: randomUUID() }, 'NOT_FOUND')
      const serialized = JSON.stringify([detail, compiled])
      expect(serialized).not.toMatch(/Hidden|My draft|element\.animate/)
      expect(serialized).not.toContain(assetId)
    }
    const logs = await db.select().from(auditLogs).where(and(eq(auditLogs.action, 'MCP_TOOL_CALL'),
      eq(auditLogs.actorUserId, userId)))
    expect(logs).toEqual(expect.arrayContaining([
      expect.objectContaining({ outcome: 'SUCCESS', grantId: result.grantId, tool: 'record_citation' }),
      expect.objectContaining({ outcome: 'DENIED', errorCode: 'CONFIDENTIAL_BLOCKED' }),
    ]))
  })

  it('projects released project search hits and technique demos into the team catalog', async () => {
    const spaceId = randomUUID()
    await db.insert(spaces).values({ id: spaceId, name: 'Released', slug: 'released', type: 'PROJECT_SPACE',
      embargoUntil: new Date(Date.now() - 60_000) })
    await db.update(assets).set({ spaceId, spaceType: 'PROJECT_SPACE' }).where(eq(assets.id, publicId))
    const projected = { id: publicId, spaceType: 'TEAM_PUBLIC' }
    expect((await success(reader, 'search_assets')).items).toMatchObject([projected])
    expect((await success(reader, 'get_technique', { techniqueId })).demoAsset).toMatchObject(projected)
  })

  it('rejects the very next tool request upon grant revocation', async () => {
    const [grant] = (await db.select().from(agentGrants)).filter(g => g.scopes.includes('glim:cite'))
    expect(grant!.lastUsedAt).toBeInstanceOf(Date)
    const revoked = await app.request('/api/v1/agent-grants/' + grant!.id + '/revoke', json({}, cookie))
    expect(revoked.status).toBe(204)
    const previous = statuses.length
    await expect(full.callTool({ name: 'list_taxonomy', arguments: {} })).rejects.toThrow()
    expect(statuses[previous]).toBe(401)
  })
})
