import { randomUUID } from 'node:crypto'
import { AssetTombstoneDtoSchema, CompleteUploadResponseSchema, type AssetPolicyTarget, type McpActorContext } from '@glim/contracts'
import { policyService } from '@glim/core/policy'
import { agentGrants, passwordResets, sessions } from '@glim/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { hashToken, newToken } from '../../apps/api/src/auth/common.js'
import {
  completeUpload, initUpload, json, png, putUpload, refresh, responseBody, tokenPair, useHarness,
  type Harness, type McpSession,
} from './helpers.js'

it('reevaluates a previously allowed policy decision after each revocation and at exact expiry', () => {
  const actor: McpActorContext = {
    type: 'mcp', userId: 'member', status: 'ACTIVE', role: 'MEMBER', projectSpaceIds: [],
    grantId: randomUUID(), grantExpiresAt: null, grantRevoked: false, scopes: ['glim:read'], allowConfidentialRead: false,
  }
  const asset: AssetPolicyTarget = {
    id: randomUUID(), ownerId: 'owner', status: 'ACTIVE', licenseType: 'INTERNAL_ORIGINAL',
    spaceType: 'TEAM_PUBLIC', spaceId: null, spaceEmbargoUntil: null,
  }
  const now = new Date()
  for (const [patch, code] of [
    [{ grantRevoked: true }, 'GRANT_REVOKED'], [{ status: 'DISABLED' }, 'ACCOUNT_DISABLED'],
    [{ grantExpiresAt: now.toISOString() }, 'GRANT_EXPIRED'],
  ] as const) {
    expect(policyService.canInvokeMcpTool(actor, 'list_taxonomy', now)).toEqual({ allowed: true })
    expect(policyService.evaluateAsset(actor, asset, now).capabilities.canReadMedia).toBe(true)
    const revoked = { ...actor, ...patch }
    expect(policyService.canInvokeMcpTool(revoked, 'list_taxonomy', now)).toEqual({ allowed: false, code })
    expect(policyService.evaluateAsset(revoked, asset, now).capabilities.canReadMedia).toBe(false)
  }
  const archived = { ...asset, status: 'ARCHIVED' as const }
  expect(policyService.getMediaCacheControl(asset, 'thumb_480')).toBe('private, no-cache')
  expect(policyService.getMediaCacheControl(archived, 'thumb_480')).toBe('private, no-store')
  expect(policyService.evaluateAsset(actor, archived)).toMatchObject({
    canViewTombstone: true, capabilities: { canView: false, canReadMedia: false },
  })
})

async function taxonomy(session: McpSession, expected: 200 | 401) {
  const index = session.statuses.length
  const call = session.client.callTool({ name: 'list_taxonomy', arguments: {} })
  if (expected === 200) {
    const result = await call
    expect(result.isError).not.toBe(true)
    expect(result.structuredContent?.domains).toHaveLength(11)
  } else {
    await expect.soft(call).rejects.toThrow()
  }
  // A subsequent retry must never hide a successful first dispatch.
  expect.soft(session.statuses[index], 'first MCP POST').toBe(expected)
}

const thumbnail = (id: string) => `/media/${id}/thumb_480/1`
const detail = (id: string) => '/api/v1/assets/' + id

async function publishedImage(h: Harness, title: string) {
  const { handleMediaBasicJob } = await import('../../apps/worker/src/jobs.js')
  const { app, alice: { cookie } } = h
  const upload = await initUpload(app, cookie, png)
  expect((await putUpload(app, cookie, upload, png)).status).toBe(204)
  const completed = await completeUpload(app, cookie, upload.sessionId, { title, spaceType: 'TEAM_PUBLIC' })
  const { asset } = CompleteUploadResponseSchema.parse(await responseBody(completed, 201))
  expect(asset.spaceType).toBe('TEAM_PUBLIC')
  await handleMediaBasicJob(h, { assetId: asset.id, version: 1 })
  return asset
}

async function warmMedia(h: Harness, id: string, auth: Record<string, string>) {
  const path = thumbnail(id)
  const response = await h.app.request(path, { headers: auth })
  expect(response.status).toBe(200)
  const image = Buffer.from(await response.arrayBuffer())
  expect(image.toString('ascii', 8, 12)).toBe('WEBP')
  const etag = response.headers.get('etag')!
  expect(etag).toMatch(/^"[a-f0-9]{64}"$/)
  expect(response.headers.get('cache-control')).toBe('private, no-cache')
  const conditional = await h.app.request(path, { headers: { ...auth, 'If-None-Match': etag } })
  expect(conditional.status).toBe(304)
  expect((await h.app.request(path, { method: 'HEAD', headers: auth })).status).toBe(200)
  const range = await h.app.request(path, { headers: { ...auth, Range: 'bytes=0-15' } })
  expect(range.status).toBe(206)
  expect(Buffer.from(await range.arrayBuffer())).toEqual(image.subarray(0, 16))
  return etag
}

async function mediaDenied(h: Harness, id: string, auth: Record<string, string>, etag: string, archived = false) {
  const requests: RequestInit[] = [
    { headers: auth }, { headers: { ...auth, 'If-None-Match': etag } }, { method: 'HEAD', headers: auth },
    { headers: { ...auth, Range: archived ? 'bytes=0-10' : 'bytes=0-15' } },
  ]
  for (const init of requests) {
    const response = await h.app.request(thumbnail(id), init)
    expect.soft(archived ? [404] : [401, 403], 'media authorization before cache and range').toContain(response.status)
    expect.soft(response.headers.get('cache-control')).toBe('private, no-store')
    for (const name of ['etag', 'content-range', 'x-accel-redirect']) expect.soft(response.headers.has(name)).toBe(false)
    await response.body?.cancel()
  }
}

describe.skipIf(!process.env.DATABASE_URL)('very next request after a committed revocation', () => {
  const h = useHarness()

  it('cuts off tools, conditional media, Markdown and refresh on explicit grant revocation', async () => {
    const { app, grant, alice } = h()
    const { id } = await publishedImage(h(), 'Revoke grant')
    const session = await grant(alice.cookie)
    const path = detail(id) + '.md'
    expect((await app.request(path, { headers: session.bearer })).status).toBe(200)
    const etag = await warmMedia(h(), id, session.bearer)
    await taxonomy(session, 200)
    const revoked = await app.request(`/api/v1/agent-grants/${session.grantId}/revoke`, json(alice.cookie))
    expect(revoked.status).toBe(204)
    await Promise.all([
      taxonomy(session, 401),
      mediaDenied(h(), id, session.bearer, etag),
      Promise.resolve(app.request(path, { headers: session.bearer })).then(res => expect.soft([401, 403]).toContain(res.status)),
    ])
    expect((await refresh(app, session.refreshToken)).status).toBe(400)
  }, 20_000)

  it('invalidates the rotated access and refresh pair on the first replay of the spent refresh token', async () => {
    const { app, grant, db, alice, openMcp } = h()
    const first = await grant(alice.cookie)
    const next = await tokenPair(await refresh(app, first.refreshToken))
    expect(next.refresh_token === first.refreshToken).toBe(false)
    const rotated = await openMcp(next.access_token)
    await taxonomy(rotated, 200)
    expect(await responseBody(await refresh(app, first.refreshToken), 400)).toEqual({ error: 'invalid_grant' })
    await taxonomy(rotated, 401)
    await taxonomy(first, 401)
    expect((await refresh(app, next.refresh_token)).status).toBe(400)
    const [row] = await db.select().from(agentGrants).where(eq(agentGrants.id, first.grantId))
    expect(row?.revokedAt).toBeInstanceOf(Date)
    expect(row?.revokeReason).toBe('REFRESH_REPLAY')
  }, 15_000)

  it('kills the active Web and MCP sessions on disable and never revives either on enable', async () => {
    const { app, grant, admin, bob, db } = h()
    const { id } = await publishedImage(h(), 'Disable account')
    const headers = { cookie: bob.cookie }
    const session = await grant(bob.cookie)
    const change = (action: string) => app.request(`/api/v1/admin/users/${bob.id}/${action}`, json(admin.cookie))
    const web = async (status: number) => {
      for (const path of ['/api/v1/auth/me', '/api/v1/search']) {
        expect.soft((await app.request(path, { headers })).status, path).toBe(status)
      }
    }
    await web(200)
    await taxonomy(session, 200)
    const etag = await warmMedia(h(), id, headers)
    expect((await change('disable')).status).toBe(204)
    await Promise.all([web(401), mediaDenied(h(), id, headers, etag), taxonomy(session, 401)])
    expect(await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, bob.id))).toEqual([])
    expect((await change('enable')).status).toBe(204)
    await Promise.all([web(401), mediaDenied(h(), id, headers, etag), taxonomy(session, 401)])
    expect((await refresh(app, session.refreshToken)).status).toBe(400)
  }, 20_000)

  it('consumes a 30-minute reset exactly once and invalidates the previous cookie', async () => {
    const { app, db, curator, admin } = h()
    const me = () => app.request('/api/v1/auth/me', { headers: { cookie: curator.cookie } })
    expect((await me()).status).toBe(200)
    const issued = await app.request(`/api/v1/admin/users/${curator.id}/password-reset`, json(admin.cookie))
    const { resetPath } = await responseBody(issued, 201) as { resetPath: string }
    const token = resetPath.split('/').pop()!
    const [row] = await db.select().from(passwordResets).where(eq(passwordResets.tokenHash, hashToken(token)))
    expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(30 * 60_000)
    const consume = () => app.request('/api/v1/auth/reset-password', json('', { token, password: newToken() }))
    const attempts = await Promise.all([consume(), consume()])
    expect(attempts.filter(r => r.status === 204)).toHaveLength(1)
    expect([400, 404]).toContain(attempts.find(r => r.status !== 204)?.status)
    expect((await me()).status).toBe(401)
    expect([400, 404]).toContain((await consume()).status)
  }, 15_000)

  it('cuts off cached derivatives and limits the tombstone to authorized Web detail', async () => {
    const { app, grant, alice, admin } = h()
    const title = 'CANARY_ARCHIVE_CUTOFF'
    const { id, code } = await publishedImage(h(), title)
    const headers = { cookie: admin.cookie }
    const session = await grant(alice.cookie)
    const get = () => session.client.callTool({ name: 'get_asset', arguments: { assetId: id } })
    expect((await get()).structuredContent).toMatchObject({ asset: { id, title } })
    for (const suffix of ['', '.md']) expect((await app.request(detail(id) + suffix, { headers })).status).toBe(200)
    const etag = await warmMedia(h(), id, headers)
    const archived = await app.request(detail(id) + '/archive', json(alice.cookie, { confirm: true, reason: 'Retired' }))
    const tombstone = AssetTombstoneDtoSchema.parse(await responseBody(archived))
    expect(tombstone).toEqual({ id, code, status: 'ARCHIVED', archivedAt: expect.any(String), archiveReason: 'Retired' })
    await mediaDenied(h(), id, headers, etag, true)
    for (const suffix of ['', '.md']) {
      const body = await responseBody(await app.request(detail(id) + suffix, { headers }), 410)
      expect(body).toEqual({
        code: 'ASSET_ARCHIVED', message: 'ASSET_ARCHIVED', requestId: expect.any(String), details: { tombstone },
      })
    }
    const result = await get()
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toBeUndefined()
    expect(result.content).toEqual([{ type: 'text', text: 'NOT_FOUND' }])
    for (const suffix of ['', '.md']) {
      const response = await app.request(detail(id) + suffix, { headers: session.bearer })
      expect(await responseBody(response, 404)).toMatchObject({ code: 'NOT_FOUND' })
    }
    expect(JSON.stringify(result)).not.toContain(title)
  }, 20_000)
})
