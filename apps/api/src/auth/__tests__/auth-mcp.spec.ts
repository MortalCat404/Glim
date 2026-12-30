import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  AgentGrantDtoSchema, McpActorContextSchema, UserDtoSchema, type UserDto,
} from '@glim/contracts'
import {
  accounts, agentGrants, auditLogs, createDb, domainEvents, oauthAccessTokens,
  oauthRefreshTokens, passwordResets, schema, sessions, spaceMembers, spaces, userInvites, users,
} from '@glim/db'
import { betterAuth, type Auth } from 'better-auth'
import { eq, getTableColumns } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createApp, type ApiApp } from '../../app.js'
import { bootstrapAdmin } from '../../cli/bootstrap-admin.js'
import { parseRegisterMcpClientArgs, registerMcpClientCli } from '../../cli/register-mcp-client.js'
import { resolveMcpActor } from '../../mcp/auth.js'
import {
  isLoopbackRedirectUri, matchesRedirectUri, oauthScopes, registeredClientSchema,
  registerMcpClient, verifyPkceS256,
} from '../../mcp/clients.js'
import { handleMcp } from '../../mcp/routes.js'
import { authOptions, createAuth } from '../better-auth.js'
import { hashToken, newToken } from '../common.js'
import { resolveWebActor } from '../middleware.js'
import { SlidingWindowLimiter } from '../rate-limit.js'

const config = { appOrigin: 'https://glim.example.org', authSecret: newToken() }
const origin = config.appOrigin
const resource = origin + '/mcp'
const redirectUri = 'http://127.0.0.1:45551/callback'
const client = { clientId: 'glim-test', name: 'Glim Test', redirectUris: [redirectUri] }
const challenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')
const password = newToken()
const email = () => randomUUID() + '@example.org'
const json = (body: unknown, cookie = ''): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie, origin },
  body: JSON.stringify(body),
})
function cookieOf(response: Response) {
  const cookie = response.headers.getSetCookie()[0]
  expect(cookie).toBeDefined()
  expect(cookie).toMatch(/HttpOnly/i)
  expect(cookie).toMatch(/SameSite=Lax/i)
  expect(cookie).toMatch(/Secure/i)
  expect(cookie).not.toMatch(/Domain=/i)
  return cookie!.split(';')[0]!
}

function rpc(method: string, token: string, params = {}) {
  return new Request(resource, {
    method: 'POST', headers: {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-11-25', Authorization: 'Bearer ' + token,
    }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
}

type Dispatch = (path: string, init: RequestInit) => Promise<Response>
const tokens = z.object({ access_token: z.string(), refresh_token: z.string() })
const redirect = z.object({ url: z.string() })
const exchange = (values: Record<string, string>): RequestInit => ({
  method: 'POST', body: new URLSearchParams({ client_id: client.clientId, resource, ...values }),
})
const refresh = (refresh_token: string) => exchange({ grant_type: 'refresh_token', refresh_token })

async function authorize(dispatch: Dispatch, cookie: string) {
  const verifier = newToken()
  const state = newToken()
  const query = new URLSearchParams({
    client_id: client.clientId, redirect_uri: redirectUri, response_type: 'code', state,
    resource, scope: 'glim:read offline_access', code_challenge_method: 'S256',
    code_challenge: challenge(verifier), prompt: 'consent',
  })
  const result = await dispatch('/oauth2/authorize?' + query, { headers: { cookie, accept: 'application/json' } })
  expect(result.status).toBe(200)
  const consent = new URL(redirect.parse(await result.json()).url, origin)
  expect(consent.pathname).toBe('/oauth/consent')
  const accepted = await dispatch('/oauth2/consent', json({ accept: true, oauth_query: consent.search.slice(1) }, cookie))
  expect(accepted.status).toBe(200)
  const url = new URL(redirect.parse(await accepted.json()).url)
  expect(url.origin + url.pathname).toBe(redirectUri)
  expect(url.searchParams.get('state')).toBe(state)
  expect(url.searchParams.get('iss')).toBe(origin)
  const code = z.string().parse(url.searchParams.get('code'))
  const payload = { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }
  const rejected = await dispatch('/oauth2/token', exchange({ ...payload, code_verifier: newToken() }))
  expect(rejected.status).toBe(400)
  const issued = await dispatch('/oauth2/token', exchange(payload))
  expect(issued.status).toBe(200)
  return tokens.parse(await issued.json())
}

describe('Wave 1A protocol and policy', () => {
  it('accepts the RFC 7636 S256 vector and rejects plain, wrong and malformed verifiers', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    const expected = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
    expect(verifyPkceS256(verifier, expected, 'S256')).toBe(true)
    expect(verifyPkceS256(verifier, verifier, 'plain')).toBe(false)
    expect(verifyPkceS256(newToken(), expected, 'S256')).toBe(false)
    expect(verifyPkceS256('short', challenge('short'), 'S256')).toBe(false)
  })

  it('matches only literal loopback, exact path and query, and an explicit port', () => {
    expect(isLoopbackRedirectUri('http://[::1]:31500/return')).toBe(true)
    expect(matchesRedirectUri('http://127.0.0.1:1234/callback', [redirectUri])).toBe(true)
    expect(matchesRedirectUri(redirectUri + '?extra=1', [redirectUri])).toBe(false)
    expect(matchesRedirectUri(redirectUri + '/', [redirectUri])).toBe(false)
    expect(matchesRedirectUri('http://[::1]:45551/callback', [redirectUri])).toBe(false)
    for (const uri of ['http://localhost:80/cb', 'http://127.1:80/cb', 'http://127.0.0.1/cb',
      'http://127.0.0.1:0/cb', 'http://[::1]:65536/cb', 'http://127.0.0.1:80/../cb',
      'http://127.0.0.1:80@evil.example/cb', 'https://site.example/cb', redirectUri + '#fragment']) {
      expect(isLoopbackRedirectUri(uri)).toBe(false)
    }
    expect(registeredClientSchema.safeParse(client).success).toBe(true)
    expect(registeredClientSchema.safeParse({ ...client, skipConsent: true }).success).toBe(false)
    expect(registeredClientSchema.safeParse({ ...client, clientId: 'https://unknown.example' }).success).toBe(false)
  })

  it('normalizes limiter keys, honors IP isolation and slides at the window boundary', () => {
    const limiter = new SlidingWindowLimiter(2, 100)
    limiter.check('a', 'User@example.org', 0)
    limiter.check('a', ' user@example.org ', 50)
    expect(() => limiter.check('a', 'USER@example.org', 99)).toThrow('RATE_LIMITED')
    limiter.check('b', 'user@example.org', 99)
    limiter.check('a', 'user@example.org', 100)
    expect(() => limiter.check('a', 'user@example.org', 101)).toThrow('RATE_LIMITED')
  })

  it('generates 256-bit base64url values and stores their lowercase SHA-256 digests', () => {
    const value = newToken()
    expect(value).toMatch(/^[\w-]{43}$/)
    expect(Buffer.from(value, 'base64url')).toHaveLength(32)
    expect(hashToken(value)).toMatch(/^[a-f0-9]{64}$/)
    expect(hashToken(value)).toBe(createHash('sha256').update(value).digest('hex'))
  })

  it('covers every installed plugin field and uses only the MCP provider and host-only cookies', async () => {
    const options = authOptions(config)
    expect(options.plugins).toHaveLength(1)
    expect(options.disabledPaths).toEqual(expect.arrayContaining(['/sign-up/email', '/oauth2/register']))
    const ctx = await betterAuth(options).$context
    expect(ctx.baseURL).toBe(origin)
    expect(ctx.authCookies.sessionToken.attributes).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax' })
    expect(ctx.authCookies.sessionToken.attributes.domain).toBeUndefined()
    for (const [model, table] of Object.entries(ctx.tables)) {
      const name = (model + 's') as keyof typeof schema
      const columns = getTableColumns(schema[name] as typeof users)
      expect(Object.keys(columns), model).toEqual(expect.arrayContaining(['id', ...Object.keys(table.fields)]))
    }
    const local = await betterAuth(authOptions({ ...config, appOrigin: 'http://glim.localhost:8080' })).$context
    expect(local.authCookies.sessionToken.attributes.secure).toBe(false)
  })

  it('publishes exact discovery, challenges unauthenticated requests, blocks DCR and sign-up', async () => {
    const db = createDb('postgresql://localhost/unused')
    try {
      const auth = betterAuth(authOptions(config))
      const app = createApp({ config, db, auth })
      const response = await app.request('/.well-known/oauth-protected-resource')
      expect(await response.json()).toEqual({
        resource, authorization_servers: [origin], scopes_supported: ['glim:read', 'glim:cite', 'glim:inbox:write'],
        bearer_methods_supported: ['header'],
      })
      const metadata = await (await app.request('/.well-known/oauth-authorization-server')).json()
      expect(metadata).toMatchObject({
        issuer: origin, authorization_endpoint: origin + '/api/auth/oauth2/authorize',
        token_endpoint: origin + '/api/auth/oauth2/token', code_challenge_methods_supported: ['S256'],
      })
      expect(metadata).not.toHaveProperty('registration_endpoint')
      const denied = await app.request('/mcp', { headers: { 'X-Request-Id': 'test-req' } })
      expect(denied.status).toBe(401)
      expect(denied.headers.get('WWW-Authenticate')).toBe(
        `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`)
      expect(await denied.json()).toMatchObject({ code: 'UNAUTHORIZED', requestId: 'test-req' })
      expect((await app.request('/api/auth/ok')).status).toBe(200)
      expect((await app.request('/api/auth/sign-up/email', json({}))).status).toBe(403)
      for (const route of ['oauth2/register', 'mcp/register', 'oauth2/create-client', 'admin/oauth2/create-client']) {
        expect((await app.request('/api/auth/' + route, json({}))).status).toBe(404)
      }
      expect((await app.request('/api/auth/oauth2/authorize?resource=' + resource + '&code_challenge_method=plain')).status).toBe(400)
      expect((await app.request('/api/auth/oauth2/token', exchange({
        grant_type: 'refresh_token', resource: resource + '/',
      }))).status).toBe(400)
      expect(db.$client.totalCount).toBe(0)
    } finally {
      await db.$client.end()
    }
  })

  it('uses the real Better Auth provider for signed consent, PKCE exchange and rotation in memory', async () => {
    const auth = betterAuth(authOptions(config))
    const ctx = await auth.$context
    const user = await ctx.internalAdapter.createUser({ name: 'Test', email: email(), emailVerified: false }, { method: 'email-password' })
    await ctx.internalAdapter.createAccount({
      userId: user.id, accountId: user.id, providerId: 'credential', password: await ctx.password.hash(password),
    })
    const signIn = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true })
    await ctx.adapter.create({ model: 'oauthClient', data: {
      ...client, applicationType: 'native', tokenEndpointAuthMethod: 'none', skipConsent: false,
      scopes: oauthScopes, requirePKCE: true, grantTypes: ['authorization_code', 'refresh_token'], responseTypes: ['code'],
    } })
    await ctx.adapter.create({ model: 'oauthClientResource', data: { clientId: client.clientId, resourceId: resource } })
    const dispatch: Dispatch = (path, init) => auth.handler(new Request(origin + path, init))
    const pair = await authorize(dispatch, cookieOf(signIn))
    for (const [model, value] of [['oauthAccessToken', pair.access_token], ['oauthRefreshToken', pair.refresh_token]] as const) {
      const [token] = await ctx.adapter.findMany({ model })
      expect(token).toMatchObject({ token: hashToken(value), resources: [resource], userId: user.id })
    }
    const rotated = await dispatch('/oauth2/token', refresh(pair.refresh_token))
    expect(rotated.status).toBe(200)
    expect(tokens.parse(await rotated.json()).refresh_token).not.toBe(pair.refresh_token)
    expect((await dispatch('/oauth2/token', refresh(pair.refresh_token))).status).toBe(400)
  })

  it('rejects cross-origin mutations and shares throttling across both sign-in paths', async () => {
    const db = createDb('postgresql://localhost/unused')
    const limiter = new SlidingWindowLimiter(1)
    const address = email()
    limiter.check('unknown', address)
    const app = createApp({ db, config, auth: betterAuth(authOptions(config)), limiter })
    try {
      for (const path of ['/api/auth/sign-in/email', '/api/v1/auth/sign-in']) {
        const response = await app.request(path, json({ email: address.toUpperCase(), password }))
        expect(response.status).toBe(429)
        expect(response.headers.get('Cache-Control')).toBe('no-store')
      }
      const blocked = await app.request('/api/v1/auth/sign-out', {
        method: 'POST', headers: { origin: 'https://other.example.org' },
      })
      expect(blocked.status).toBe(403)
      expect(db.$client.totalCount).toBe(0)
    } finally {
      await db.$client.end()
    }
  })

  it('uses the v2 stateless SDK and delegates tool capability checks to PolicyService', async () => {
    const actor = McpActorContextSchema.parse({
      userId: 'unit', type: 'mcp', status: 'ACTIVE', role: 'MEMBER', grantId: randomUUID(),
      grantRevoked: false, grantExpiresAt: null, scopes: ['glim:cite'], projectSpaceIds: [], allowConfidentialRead: false,
    })
    expect(await (await handleMcp(rpc('ping', newToken()), actor)).json()).toMatchObject({ result: {} })
    expect(await (await handleMcp(rpc('tools/list', newToken()), actor)).json()).toMatchObject({ result: { tools: [] } })
    const denied = await handleMcp(rpc('tools/call', newToken(), { name: 'search_assets' }), actor)
    expect(await denied.json()).toMatchObject({ result: { isError: true, content: [{ text: 'INSUFFICIENT_SCOPE' }] } })
  })
})

// Apply the actual migrations to a disposable schema. A separate pool (not a
// shared transaction) lets competing requests hit independent PostgreSQL sessions.
describe.skipIf(!process.env.DATABASE_URL)('PostgreSQL 17 auth and immediate revocation', () => {
  const fixture = 'glim_auth_' + randomUUID().replaceAll('-', '')
  let db: ReturnType<typeof createDb>
  let app: ApiApp
  let auth: Auth
  let adminCookie: string
  let admin: UserDto
  let firstLink: string
  const adminEmail = email()
  const dispatch: Dispatch = async (path, init) => app.request('/api/auth' + path, init)
  const me = (cookie: string) => app.request('/api/v1/auth/me', { headers: { cookie } })
  const adminPost = (path: string, data = {}) => app.request('/api/v1/admin/' + path, json(data, adminCookie))
  const accept = (token: string, address: string) => app.request('/api/v1/auth/accept-invite',
    json({ token, email: address, password, name: 'Glim Member' }))

  async function invite() {
    const address = email()
    const response = await adminPost('invites', { email: address, role: 'MEMBER' })
    expect(response.status).toBe(201)
    const id = z.uuid().parse(response.headers.get('Location')?.split('/').pop())
    const body = z.object({ invitePath: z.string() }).parse(await response.json())
    return { id, address, token: body.invitePath.slice('/invite/'.length) }
  }

  async function member() {
    const { token, address } = await invite()
    const response = await accept(token, address)
    expect(response.status).toBe(200)
    return { cookie: cookieOf(response), user: UserDtoSchema.parse(await response.json()), token }
  }

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!)
    url.searchParams.set('options', `-c search_path=${fixture},public`)
    db = createDb(url.toString())
    const pool = db.$client
    await pool.query(`CREATE SCHEMA "${fixture}"`)
    const check = await pool.query('SELECT current_schema() AS name, current_setting(\'server_version_num\')::int AS version')
    expect(check.rows[0].name).toBe(fixture)
    expect(check.rows[0].version).toBeGreaterThanOrEqual(170000)
    const migrations = new URL('../../../../../packages/db/drizzle/', import.meta.url)
    const journal = JSON.parse(await readFile(new URL('meta/_journal.json', migrations), 'utf8'))
    for (const { tag } of journal.entries) {
      const sql = await readFile(new URL(`${tag}.sql`, migrations), 'utf8')
      await pool.query(sql.replaceAll('"public".', `"${fixture}".`))
    }
    auth = createAuth(db, config)
    await auth.$context
    await registerMcpClient(db, origin, client)
    app = createApp({
      db, auth, config, limiter: new SlidingWindowLimiter(100),
      registerRoutes(router, deps) {
        router.get('/probe', async c => c.json(await resolveWebActor(c, deps)))
      },
    })
    firstLink = await bootstrapAdmin(db, origin, adminEmail, 'Admin')
    const activated = await accept(firstLink.split('/').pop()!, adminEmail.toUpperCase())
    expect(activated.status).toBe(200)
    adminCookie = cookieOf(activated)
    admin = UserDtoSchema.parse(await activated.json())
  }, 30_000)

  afterAll(async () => {
    if (db) {
      try {
        await db.$client.query(`DROP SCHEMA IF EXISTS "${fixture}" CASCADE`)
      } finally {
        await db.$client.end()
      }
    }
  })

  it('bootstraps exactly one ADMIN with a 30 minute hashed invite and no public sign-up', async () => {
    expect(admin.role).toBe('ADMIN')
    expect(firstLink.startsWith(origin + '/invite/')).toBe(true)
    const [invite] = await db.select().from(userInvites).where(eq(userInvites.acceptedUserId, admin.id))
    expect(invite?.createdBy).toBeNull()
    expect(invite!.expiresAt.getTime() - invite!.createdAt.getTime()).toBe(1_800_000)
    expect(invite?.tokenHash).toBe(hashToken(firstLink.split('/').pop()!))
    await expect(bootstrapAdmin(db, origin, email())).rejects.toMatchObject({ code: 'CONFLICT' })
    const signup = await app.request('/api/auth/sign-up/email', json({ name: 'Test', email: email(), password }))
    expect(signup.status).toBe(403)
    expect((await me(adminCookie)).status).toBe(200)
  })

  it('consumes an invite exactly once across five connections and rolls back an email mismatch', async () => {
    const { id, token, address } = await invite()
    const [row] = await db.select().from(userInvites).where(eq(userInvites.id, id))
    expect(row?.tokenHash).toBe(hashToken(token))
    expect(JSON.stringify(row)).not.toContain(token)
    expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(72 * 3_600_000)
    expect((await accept(token, email())).status).toBe(400)
    const results = await Promise.all(Array.from({ length: 5 }, () => accept(token, address)))
    expect(results.filter(r => r.ok)).toHaveLength(1)
    for (const response of results.filter(r => !r.ok)) {
      expect(await response.json()).toMatchObject({ code: 'INVITE_ALREADY_USED' })
    }
    const accepted = await db.select().from(users).where(eq(users.email, address))
    expect(accepted).toHaveLength(1)
    const [account] = await db.select().from(accounts).where(eq(accounts.userId, accepted[0]!.id))
    expect(account?.password).not.toBe(password)
    expect(await (await auth.$context).password.verify({ hash: account!.password!, password })).toBe(true)
    const list = await app.request('/api/v1/admin/invites', { headers: { cookie: adminCookie } })
    expect(list.status).toBe(200)
    expect(await list.text()).not.toMatch(/tokenHash|invitePath/)
  })

  it('rejects expired and revoked invites, and non-admin invite creation', async () => {
    const expired = await invite()
    await db.update(userInvites).set({
      createdAt: new Date(Date.now() - 100_000), expiresAt: new Date(Date.now() - 10_000),
    }).where(eq(userInvites.id, expired.id))
    expect(await (await accept(expired.token, expired.address)).json()).toMatchObject({ code: 'INVITE_EXPIRED' })
    const revoked = await invite()
    expect((await adminPost('invites/' + revoked.id + '/revoke')).status).toBe(204)
    expect(await (await accept(revoked.token, revoked.address)).json()).toMatchObject({ code: 'INVITE_REVOKED' })
    const { cookie } = await member()
    expect((await app.request('/api/v1/admin/invites', json({ role: 'ADMIN' }, cookie))).status).toBe(403)
  })

  it('reads space membership on the next request and ends the current session on sign-out', async () => {
    const { cookie, user } = await member()
    const probe = async () => (await app.request('/probe', { headers: { cookie } })).json()
    expect(await probe()).toMatchObject({ projectSpaceIds: [] })
    const [space] = await db.insert(spaces).values({ type: 'PROJECT_SPACE', name: 'P', slug: randomUUID() }).returning()
    await db.insert(spaceMembers).values({ userId: user.id, spaceId: space!.id })
    expect(await probe()).toMatchObject({ projectSpaceIds: [space!.id] })
    expect((await app.request('/api/v1/auth/sign-out', json({}, cookie))).status).toBe(204)
    expect((await me(cookie)).status).toBe(401)
  })

  it('resets once and rejects every old cookie and the previous password immediately', async () => {
    const { user, cookie } = await member()
    const login = (value: string) => app.request('/api/v1/auth/sign-in', json({ email: user.email, password: value }))
    const second = cookieOf(await login(password))
    const response = await adminPost(`users/${user.id}/password-reset`)
    const { resetPath } = z.object({ resetPath: z.string() }).parse(await response.json())
    const token = resetPath.split('/').pop()!
    const [row] = await db.select().from(passwordResets).where(eq(passwordResets.userId, user.id))
    expect(row?.tokenHash).toBe(hashToken(token))
    expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(30 * 60_000)
    const next = newToken()
    const reset = () => app.request('/api/v1/auth/reset-password', json({ token, password: next }))
    expect((await reset()).status).toBe(204)
    expect((await me(cookie)).status).toBe(401)
    expect((await me(second)).status).toBe(401)
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0)
    expect((await reset()).status).toBe(400)
    expect((await login(password)).status).toBe(401)
    expect((await login(next)).status).toBe(200)
    const logs = JSON.stringify(await db.select().from(auditLogs))
    for (const secret of [token, next, password, resetPath]) expect(logs).not.toContain(secret)
  })

  it('binds rotation to one grant, revokes immediately and creates a distinct grant on re-authorization', async () => {
    const { cookie, user } = await member()
    const pair = await authorize(dispatch, cookie)
    const actor = await resolveMcpActor(rpc('ping', pair.access_token), db, config)
    expect(actor.scopes).toEqual(['glim:read'])
    const next = tokens.parse(await (await dispatch('/oauth2/token', refresh(pair.refresh_token))).json())
    expect((await resolveMcpActor(rpc('ping', next.access_token), db, config)).grantId).toBe(actor.grantId)
    expect((await app.request(rpc('ping', next.access_token))).status).toBe(200)
    const list = await app.request('/api/v1/agent-grants?userId=' + user.id, { headers: { cookie: adminCookie } })
    expect(AgentGrantDtoSchema.array().parse(await list.json())).toHaveLength(1)
    const path = '/api/v1/agent-grants/' + actor.grantId + '/revoke'
    expect((await app.request(path, json({}, (await member()).cookie))).status).toBe(403)
    expect((await app.request(path, json({}, cookie))).status).toBe(204)
    const rejected = await app.request(rpc('ping', next.access_token))
    expect(rejected.status).toBe(403)
    expect(await rejected.json()).toMatchObject({ code: 'GRANT_REVOKED' })
    expect((await dispatch('/oauth2/token', refresh(next.refresh_token))).status).toBe(400)
    const replacement = await authorize(dispatch, cookie)
    const fresh = await resolveMcpActor(rpc('ping', replacement.access_token), db, config)
    expect(fresh.grantId).not.toBe(actor.grantId)
    expect((await app.request(rpc('ping', pair.access_token))).status).toBe(403)
    expect((await dispatch('/oauth2/token', refresh(pair.refresh_token))).status).toBe(400)
    expect((await app.request(rpc('ping', replacement.access_token))).status).toBe(200)
    const logs = JSON.stringify(await db.select().from(auditLogs))
    for (const secret of [pair.access_token, pair.refresh_token, next.access_token, next.refresh_token]) {
      expect(logs).not.toContain(secret)
    }
  })

  it('atomically disables web sessions and all grants without restoring them on enable', async () => {
    const { user, cookie } = await member()
    const pair = await authorize(dispatch, cookie)
    const second = await authorize(dispatch, cookie)
    expect((await me(cookie)).status).toBe(200)
    expect((await app.request(rpc('ping', pair.access_token))).status).toBe(200)
    expect((await adminPost(`users/${user.id}/disable`)).status).toBe(204)
    expect((await me(cookie)).status).toBe(401)
    expect(await (await app.request(rpc('ping', pair.access_token))).json()).toMatchObject({ code: 'ACCOUNT_DISABLED' })
    expect((await dispatch('/oauth2/token', refresh(second.refresh_token))).status).toBe(400)
    expect((await app.request('/api/v1/auth/sign-in', json({ email: user.email, password }))).status).toBe(403)
    const grants = await db.select().from(agentGrants).where(eq(agentGrants.userId, user.id))
    expect(grants).toHaveLength(2)
    expect(grants.every(grant => grant.revokedAt && grant.revokedBy === admin.id)).toBe(true)
    const events = await db.select().from(domainEvents)
    expect(events.map(row => row.type)).toEqual(expect.arrayContaining(['USER_CHANGED', 'SESSION_REVOKED', 'GRANT_REVOKED']))
    for (const grant of grants) expect(events.some(e => e.resourceId === grant.id && e.type === 'GRANT_REVOKED')).toBe(true)
    expect((await adminPost(`users/${user.id}/enable`)).status).toBe(204)
    expect((await me(cookie)).status).toBe(401)
    expect((await app.request(rpc('ping', second.access_token))).status).toBe(403)
    expect((await dispatch('/oauth2/token', refresh(pair.refresh_token))).status).toBe(400)
  })

  it('limits refresh replay revocation to the affected grant even for the same client and user', async () => {
    const { cookie } = await member()
    const first = await authorize(dispatch, cookie)
    const other = await authorize(dispatch, cookie)
    const rotated = tokens.parse(await (await dispatch('/oauth2/token', refresh(first.refresh_token))).json())
    expect((await dispatch('/oauth2/token', refresh(first.refresh_token))).status).toBe(400)
    expect((await app.request(rpc('ping', rotated.access_token))).status).toBe(403)
    expect((await dispatch('/oauth2/token', refresh(rotated.refresh_token))).status).toBe(400)
    expect((await app.request(rpc('ping', other.access_token))).status).toBe(200)
    expect((await dispatch('/oauth2/token', refresh(other.refresh_token))).status).toBe(200)
  })

  it('rejects mismatched issuers, resources and expired grants, and keeps credentials out of audit records', async () => {
    const { cookie, user, token } = await member()
    const pair = await authorize(dispatch, cookie)
    const request = () => app.request(rpc('ping', pair.access_token))
    const access = eq(oauthAccessTokens.userId, user.id)
    await db.update(oauthAccessTokens).set({ issuer: origin + '/api/auth' }).where(access)
    expect((await request()).status).toBe(401)
    await db.update(oauthAccessTokens).set({ issuer: origin, resources: [resource + '/'] }).where(access)
    expect((await request()).status).toBe(401)
    await db.update(oauthAccessTokens).set({ resources: [resource] }).where(access)
    await db.update(oauthRefreshTokens).set({ issuer: origin + '/wrong' }).where(eq(oauthRefreshTokens.userId, user.id))
    expect((await dispatch('/oauth2/token', refresh(pair.refresh_token))).status).toBe(400)
    await db.update(agentGrants).set({ expiresAt: new Date(0) }).where(eq(agentGrants.userId, user.id))
    expect(await (await request()).json()).toMatchObject({ code: 'GRANT_EXPIRED' })
    const logs = await db.select().from(auditLogs)
    expect(logs.map(row => row.action)).toEqual(expect.arrayContaining([
      'INVITE_CREATE', 'INVITE_ACCEPT', 'SIGN_IN', 'GRANT_CREATE',
    ]))
    const serialized = JSON.stringify(logs)
    for (const secret of [cookie, password, token, pair.access_token, pair.refresh_token, firstLink.split('/').pop()!]) {
      expect(serialized).not.toContain(secret)
    }
    expect(serialized).not.toMatch(/\/invite\/|\/reset-password\/|Bearer /)
  })

  it('serves authenticated OAuth client metadata and completes interactive deny and scope-subset consent', async () => {
    const { cookie } = await member()
    expect((await app.request(`/api/v1/oauth/clients/${client.clientId}`)).status).toBe(401)
    expect((await app.request('/api/v1/oauth/clients/missing-client', { headers: { cookie } })).status).toBe(404)
    const info = await app.request(`/api/v1/oauth/clients/${client.clientId}`, { headers: { cookie } })
    expect(info.status).toBe(200)
    expect(info.headers.get('cache-control')).toBe('private, no-store')
    expect(await info.json()).toEqual({ clientId: client.clientId, name: client.name })

    const verifier = newToken()
    const state = newToken()
    const query = new URLSearchParams({
      client_id: client.clientId, redirect_uri: redirectUri, response_type: 'code', state,
      resource, scope: 'glim:read glim:cite offline_access', code_challenge_method: 'S256',
      code_challenge: challenge(verifier),
    })

    // Unauthenticated authorize redirects to /login with signed continuation params.
    const unauth = await dispatch('/oauth2/authorize?' + query, { headers: { accept: 'application/json' } })
    expect(unauth.status).toBe(200)
    const loginRedirect = new URL(redirect.parse(await unauth.json()).url, origin)
    expect(loginRedirect.pathname).toBe('/login')
    expect(loginRedirect.searchParams.get('client_id')).toBe(client.clientId)
    expect(loginRedirect.searchParams.get('sig')).toBeTruthy()

    // Authenticated authorize redirects to /oauth/consent; deny returns access_denied.
    const authz = await dispatch('/oauth2/authorize?' + query, { headers: { cookie, accept: 'application/json' } })
    expect(authz.status).toBe(200)
    const consentUrl = new URL(redirect.parse(await authz.json()).url, origin)
    expect(consentUrl.pathname).toBe('/oauth/consent')
    const denied = await dispatch('/oauth2/consent', json({ accept: false, oauth_query: consentUrl.search.slice(1) }, cookie))
    expect(denied.status).toBe(200)
    const deniedUrl = new URL(redirect.parse(await denied.json()).url)
    expect(deniedUrl.origin + deniedUrl.pathname).toBe(redirectUri)
    expect(deniedUrl.searchParams.get('error')).toBe('access_denied')
    expect(deniedUrl.searchParams.get('state')).toBe(state)

    // Approving a reduced scope subset ('glim:read') restricts the issued grant to only 'glim:read'.
    const authz2 = await dispatch('/oauth2/authorize?' + query, { headers: { cookie, accept: 'application/json' } })
    const consentUrl2 = new URL(redirect.parse(await authz2.json()).url, origin)
    const approved = await dispatch('/oauth2/consent',
      json({ accept: true, scope: 'glim:read', oauth_query: consentUrl2.search.slice(1) }, cookie))
    expect(approved.status).toBe(200)
    const approvedUrl = new URL(redirect.parse(await approved.json()).url)
    const code = z.string().parse(approvedUrl.searchParams.get('code'))
    const issued = await dispatch('/oauth2/token', exchange({
      grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier,
    }))
    expect(issued.status).toBe(200)
    const issuedBody = z.object({ access_token: z.string(), scope: z.string() }).parse(await issued.json())
    expect(issuedBody.scope.split(' ')).toEqual(['glim:read'])
    const actor = await resolveMcpActor(rpc('ping', issuedBody.access_token), db, config)
    expect(actor.scopes).toEqual(['glim:read'])
  })

  it('parses and provisions a public MCP client via register:mcp-client CLI helper', async () => {
    const parsed = parseRegisterMcpClientArgs([
      '--client-id', 'glim-codex-cli',
      '--name', 'Codex CLI',
      '--redirect-uri', 'http://127.0.0.1:8765/callback',
      '--redirect-uri', 'http://[::1]:8765/callback',
    ], { APP_ORIGIN: origin })
    expect(parsed).toEqual({
      appOrigin: origin,
      clientId: 'glim-codex-cli',
      name: 'Codex CLI',
      redirectUris: ['http://127.0.0.1:8765/callback', 'http://[::1]:8765/callback'],
    })
    expect(() => parseRegisterMcpClientArgs([
      '--client-id', 'bad-localhost',
      '--name', 'Bad',
      '--redirect-uri', 'http://localhost:8765/callback',
    ], { APP_ORIGIN: origin })).toThrow()
    const summary = await registerMcpClientCli(db, parsed)
    expect(summary).toBe(`Registered MCP client glim-codex-cli (Codex CLI) for ${resource}`)
    const { cookie } = await member()
    const lookup = await app.request('/api/v1/oauth/clients/glim-codex-cli', { headers: { cookie } })
    expect(lookup.status).toBe(200)
    expect(await lookup.json()).toEqual({ clientId: 'glim-codex-cli', name: 'Codex CLI' })
  })
})
