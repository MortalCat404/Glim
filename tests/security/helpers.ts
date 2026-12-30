// Until the root Vitest include list covers tests/security, run from the workspace root:
// node --input-type=module -e "import { startVitest } from 'vitest/node'; const ctx=await startVitest('test',['tests/security'],{ watch:false, cache:false, include:['tests/security/**/*.spec.ts'] }); await ctx.close()"
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CompleteUploadResponseSchema, InitUploadResponseSchema, UserDtoSchema, type InitUploadResponse,
} from '@glim/contracts'
import { createDb, oauthAccessTokens } from '@glim/db'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect } from 'vitest'
// These dependencies belong to @glim/api, not the workspace root.
import { Client, StreamableHTTPClientTransport } from '../../apps/api/node_modules/@modelcontextprotocol/client/dist/index.mjs'
import { PgBoss } from '../../apps/api/node_modules/pg-boss/dist/index.js'
import { createApp, type ApiApp } from '../../apps/api/src/app.js'
import { hashToken, newToken } from '../../apps/api/src/auth/common.js'
import { bootstrapAdmin } from '../../apps/api/src/cli/bootstrap-admin.js'
import { registerMcpClient } from '../../apps/api/src/mcp/clients.js'
import { apiRoutes } from '../../apps/api/src/routes/index.js'
import { createMediaQueues, LocalStorageDriver } from '../../packages/storage/src/index.js'

export const origin = 'https://glim.example.org'
const resource = origin + '/mcp'
const clientId = 'glim-security'
const redirectUri = 'http://127.0.0.1:44123/callback'
export const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQYlWPYbKlBEDGMKgIADsxngRbYbGgAAAAASUVORK5CYII=', 'base64')

export function json(cookie: string, body: unknown = {}, method = 'POST'): RequestInit {
  return { method, headers: { origin, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) }
}

export async function responseBody(response: Response, status = 200): Promise<unknown> {
  expect(response.status).toBe(status)
  return response.json()
}

async function accept(app: ApiApp, name: string, email: string, path: string) {
  const response = await app.request('/api/v1/auth/accept-invite', json('', {
    token: path.split('/').pop(), name, email, password: newToken(),
  }))
  const user = UserDtoSchema.parse(await responseBody(response))
  const cookie = response.headers.getSetCookie()[0]?.split(';')[0]
  if (!cookie) throw new Error('No Better Auth session cookie')
  return { ...user, cookie }
}

async function provision(app: ApiApp, db: ReturnType<typeof createDb>) {
  const email = randomUUID() + '@example.org'
  const admin = await accept(app, 'Admin', email, await bootstrapAdmin(db, origin, email))
  expect(admin.role).toBe('ADMIN')
  async function invite(name: string, role: 'MEMBER' | 'CURATOR') {
    const email = randomUUID() + '@example.org'
    const invite = await app.request('/api/v1/admin/invites', json(admin.cookie, { email, role }))
    const { invitePath } = await responseBody(invite, 201) as { invitePath: string }
    const user = await accept(app, name, email, invitePath)
    expect(user.role).toBe(role)
    return user
  }
  return {
    admin, alice: await invite('Alice', 'MEMBER'), bob: await invite('Bob', 'MEMBER'),
    curator: await invite('Curator', 'CURATOR'),
  }
}

export function refresh(app: ApiApp, refreshToken: string) {
  return app.request('/api/auth/oauth2/token', {
    method: 'POST', body: new URLSearchParams({
      client_id: clientId, resource, grant_type: 'refresh_token', refresh_token: refreshToken,
    }),
  })
}

export async function tokenPair(response: Response) {
  const pair = await responseBody(response) as { access_token: string; refresh_token: string }
  if (!pair.access_token || !pair.refresh_token) throw new Error('Incomplete OAuth token response')
  return pair
}

async function authorize(app: ApiApp, cookie: string, scope: string) {
  const verifier = newToken()
  const state = newToken()
  const query = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', resource,
    scope: scope + ' offline_access', state, prompt: 'consent', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  const consent = await app.request('/api/auth/oauth2/authorize?' + query, {
    headers: { cookie, accept: 'application/json' },
  })
  const location = async (res: Response) => new URL((await responseBody(res) as { url: string }).url, origin)
  const oauth_query = (await location(consent)).search.slice(1)
  const callback = await location(await app.request('/api/auth/oauth2/consent', json(cookie, { accept: true, oauth_query })))
  const code = callback.searchParams.get('code')
  if (!code || callback.searchParams.get('state') !== state) throw new Error('Invalid OAuth callback')
  return tokenPair(await app.request('/api/auth/oauth2/token', {
    method: 'POST', body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: clientId, redirect_uri: redirectUri, resource,
      code, code_verifier: verifier,
    }),
  }))
}

async function connect(app: ApiApp, accessToken: string, clients: Set<Client>) {
  const client = new Client({ name: 'glim-security', version: '1.0.0' })
  clients.add(client)
  const statuses: number[] = []
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
    authProvider: { token: async () => accessToken },
    fetch: async (url, init) => {
      const req = new Request(url, init)
      const response = await app.request(req)
      // The caller snapshots the POST count after initialization and before each tool call.
      if (req.method === 'POST' && req.url === resource) statuses.push(response.status)
      return response
    },
  }))
  return { client, statuses, bearer: { authorization: 'Bearer ' + accessToken } }
}

export type McpSession = Awaited<ReturnType<typeof connect>>

async function setup() {
  const suffix = randomUUID().replaceAll('-', '')
  const schema = 'sec_' + suffix
  const jobs = 'jobs_' + suffix
  const url = new URL(process.env.DATABASE_URL!)
  url.searchParams.set('options', `-c search_path=${schema},public`)
  const db = createDb(url.toString())
  const boss = new PgBoss({ connectionString: url.toString(), schema: jobs, supervise: false, schedule: false })
  const root = await mkdtemp(join(tmpdir(), 'glim-security-'))
  const config = { appOrigin: origin, authSecret: newToken(), masterEncryptionKey: newToken() }
  const storage = new LocalStorageDriver(root, config.authSecret)
  const clients = new Set<Client>()
  let created = false
  let started = false
  let releaseLock: (() => void) | undefined
  async function close() {
    try {
      try { await Promise.all([...clients].map(client => client.close())) }
      finally { if (started) await boss.stop() }
    } finally {
      try {
        if (created) await db.$client.query(`DROP SCHEMA IF EXISTS "${jobs}", "${schema}" CASCADE`)
      } finally {
        releaseLock?.()
        try { await db.$client.end() }
        finally { await rm(root, { recursive: true, force: true }) }
      }
    }
  }

  try {
    const pool = db.$client
    const check = await pool.query("SELECT current_setting('server_version_num')::int AS version, " +
      "to_regprocedure('public.similarity(text,text)') IS NOT NULL AS trgm")
    expect(Math.floor(check.rows[0].version / 10000)).toBeGreaterThanOrEqual(17)
    // On a pristine DB the migration installs pg_trgm in our disposable schema.
    // Serialize only that case, keeping the lock until DROP removes the extension.
    if (!check.rows[0].trgm) {
      const lock = await pool.connect()
      releaseLock = () => lock.release(true)
      await lock.query("SELECT pg_advisory_lock(hashtext('glim.security.pg_trgm'))")
    }
    await pool.query(`CREATE SCHEMA "${schema}"`)
    created = true
    expect((await pool.query('SELECT current_schema() AS name')).rows[0].name).toBe(schema)
    const migrations = new URL('../../packages/db/drizzle/', import.meta.url)
    const journal = JSON.parse(await readFile(new URL('meta/_journal.json', migrations), 'utf8'))
    for (const { tag } of journal.entries) {
      const migration = await readFile(new URL(`${tag}.sql`, migrations), 'utf8')
      await pool.query(migration.replaceAll('"public".', `"${schema}".`))
    }
    await boss.start()
    started = true
    await createMediaQueues(boss)
    const app = createApp({ db, config, registerRoutes: apiRoutes({ storage, boss, accelMode: 'direct' }) })
    await registerMcpClient(db, origin, { clientId, name: 'Security tests', redirectUris: [redirectUri] })
    const users = await provision(app, db)
    const openMcp = (token: string) => connect(app, token, clients)
    async function grant(cookie: string, scope = 'glim:read') {
      const pair = await authorize(app, cookie, scope)
      const [access] = await db.select({ id: oauthAccessTokens.grantId }).from(oauthAccessTokens)
        .where(eq(oauthAccessTokens.token, hashToken(pair.access_token)))
      if (!access?.id) throw new Error('Unbound OAuth access token')
      return { ...await openMcp(pair.access_token), grantId: access.id, refreshToken: pair.refresh_token }
    }
    return { app, db, storage, boss, config, ...users, openMcp, grant, close }
  } catch (error) {
    await close()
    throw error
  }
}

export type Harness = Awaited<ReturnType<typeof setup>>

// Register inside describe.skipIf. Do not open sockets or create storage during collection.
export function useHarness() {
  let harness: Harness
  beforeAll(async () => { harness = await setup() }, 90_000)
  afterAll(async () => { await harness?.close() }, 30_000)
  return () => harness
}

export async function initUpload(app: ApiApp, cookie: string, bytes: Buffer, fileName = 'test.png') {
  const response = await app.request('/api/v1/uploads/init', json(cookie, {
    fileName, sizeBytes: bytes.length, mediaType: 'IMAGE', mimeType: 'image/png',
  }))
  return InitUploadResponseSchema.parse(await responseBody(response, 201))
}

export function putUpload(app: ApiApp, cookie: string, upload: InitUploadResponse, bytes: Buffer) {
  return app.request(upload.uploadUrl, {
    method: 'PUT', headers: { ...upload.headers, origin, cookie }, body: new Uint8Array(bytes),
  })
}

export function completeUpload(app: ApiApp, cookie: string, sessionId: string, metadata = {}) {
  return app.request(`/api/v1/uploads/${sessionId}/complete`, json(cookie, { sessionId, ...metadata }))
}

export async function readyImage(h: Harness, title: string) {
  const { handleMediaBasicJob } = await import('../../apps/worker/src/jobs.js')
  const { app, alice: { cookie } } = h
  const upload = await initUpload(app, cookie, png)
  expect((await putUpload(app, cookie, upload, png)).status).toBe(204)
  const completed = await completeUpload(app, cookie, upload.sessionId, { title })
  const { asset } = CompleteUploadResponseSchema.parse(await responseBody(completed, 201))
  await handleMediaBasicJob(h, { assetId: asset.id, version: 1 })
  return asset
}
