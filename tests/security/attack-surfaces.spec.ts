/// <reference path="../../apps/sandbox/src/sucrase-parser.d.ts" />
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { IncomingMessage } from 'node:http'
import { Socket } from 'node:net'
import { CompleteUploadResponseSchema } from '@glim/contracts'
import {
  annotations, assets, assetVersions, auditLogs, collections, domains, systemSettings, techniques, uploadSessions, type GlimDb,
} from '@glim/db'
import { and, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { createApp, type ApiDeps } from '../../apps/api/src/app.js'
import { newToken } from '../../apps/api/src/auth/common.js'
import { registerAdminRoutes } from '../../apps/api/src/routes/admin.js'
import { compileAndEvaluateMotionCode, DisallowedImportError } from '../../apps/sandbox/src/whitelist.js'
import { validateSandboxOrigin } from '../../apps/web/src/components/sandbox/sandbox-config.js'
import { fetchExternalUrl, validateExternalUrl } from '../../apps/worker/src/ssrf.js'
import { runAssetAiTagging } from '../../packages/ai/src/index.js'
import { originalAssetKey } from '../../packages/storage/src/index.js'
import { completeUpload, initUpload, json, origin, png, putUpload, readyImage, responseBody, useHarness } from './helpers.js'

const internalHosts = [
  '127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1', '[::1]',
  '[::ffff:127.0.0.1]', '[::ffff:169.254.169.254]', '[fe80::1]', 'localhost', 'example.internal',
]

describe('outbound URL policy', () => {
  it.each(internalHosts)('blocks %s before requesting bytes', async host => {
    const attempts: string[] = []
    await expect(fetchExternalUrl('http://' + host, {}, async name => {
      expect(name).toBe('example.internal')
      return [{ address: '10.0.0.1', family: 4 }]
    }, async url => {
      attempts.push(url.host)
      throw new Error('Unexpected outbound request')
    })).rejects.toThrow('SSRF_BLOCKED')
    expect(attempts).toEqual([])
  })

  it('pins an all-public answer and rejects the same host if even one answer is private', async () => {
    const url = 'https://example.org/'
    const address = { address: '93.184.216.34', family: 4 }
    expect((await validateExternalUrl(url, async () => [address])).pinned).toEqual(address)
    await expect(validateExternalUrl(url, async () => [address, { address: '::1', family: 6 }]))
      .rejects.toThrow('SSRF_BLOCKED')
  })

  it.each([
    ['file', 'file:///etc/passwd'], ['gopher', 'gopher://example.org'], ['userinfo', 'https://user:pass@example.com'],
  ])('rejects %s before DNS', async (_, url) => {
    await expect(validateExternalUrl(url, async () => { throw new Error('Unexpected DNS lookup') }))
      .rejects.toThrow('SSRF_BLOCKED')
  })

  it.each(['127.0.0.1', '169.254.169.254'])('revalidates a 302 to %s before the second dispatch', async host => {
    // Supply only the external origin's HTTP response. No connection to either address.
    const first = 'http://93.184.216.34/'
    const dispatched: string[] = []
    await expect(fetchExternalUrl(first, {}, undefined, async (url, pinned) => {
      dispatched.push(url.href)
      expect(pinned).toEqual({ address: '93.184.216.34', family: 4 })
      const response = new IncomingMessage(new Socket())
      response.statusCode = 302
      response.headers.location = 'http://' + host
      return response
    })).rejects.toThrow('SSRF_BLOCKED')
    expect(dispatched).toEqual([first])
  })
})

describe('sandbox origin and static module boundary', () => {
  it.each([
    ['http://glim.localhost:8080', 'http://glim.localhost:8081', 'SAME_HOST_PORT_SWAP_FORBIDDEN'],
    ['https://app.example.com', 'https://sandbox.example.com', 'SAME_SITE_FORBIDDEN'],
    ['https://app.example.com', 'http://sandbox.example.org', 'INSECURE_PROTOCOL'],
  ])('disables %s → %s', (app, sandbox, reason) => {
    expect(validateSandboxOrigin(app, sandbox)).toEqual({ enabled: false, reason })
    expect(validateSandboxOrigin(app, 'https://isolated.example.net').enabled).toBe(true)
  })

  it.each([
    'import fs from "fs"', 'import "child_process"', 'const fs = require("fs")',
    'import type { ChildProcess } from "node:child_process"', 'const load = () => import("react")',
  ])('rejects %s in the compiler before evaluation', source => {
    expect(() => compileAndEvaluateMotionCode(source + '; export default function Demo() { return null }'))
      .toThrow(DisallowedImportError)
  })
})

describe('central API CSRF boundary before authentication or route dispatch', () => {
  const app = createApp({
    db: {} as GlimDb, auth: {} as ApiDeps['auth'], config: { appOrigin: origin, authSecret: newToken() },
    registerRoutes(router) { router.all('/api/v1/*', c => c.body(null, 204)) },
  })
  const cookie = 'session=test'
  const authorization = 'Bearer ' + newToken()

  it.each(['POST', 'PATCH', 'PUT', 'DELETE'])('requires explicit same-origin browser proof for %s', async method => {
    const send = (values: Record<string, string>) => app.request('/api/v1/collections', {
      method, headers: { cookie, ...values },
    })
    for (const headers of [
      {}, { origin: '' }, { origin: 'null' }, { origin: 'https://other.example.org' },
      { origin, 'Sec-Fetch-Site': 'cross-site' }, { origin, 'Sec-Fetch-Site': 'same-site' },
      { origin, 'Sec-Fetch-Site': 'none' }, { origin, 'Sec-Fetch-Site': '' },
    ] as Record<string, string>[]) {
      expect(await responseBody(await send(headers), 403)).toMatchObject({ code: 'FORBIDDEN' })
    }
    expect((await send({ origin })).status).toBe(204)
    expect((await send({ origin, 'Sec-Fetch-Site': 'same-origin' })).status).toBe(204)
  })

  it('requires Origin even before sign-in and on cookie-bearing OAuth requests', async () => {
    for (const path of ['v1/auth/sign-in', 'auth/sign-in/email', 'v1/auth/accept-invite', 'v1/auth/reset-password',
      'auth/oauth2/consent', 'auth/oauth2/continue']) {
      expect((await app.request('/api/' + path, { method: 'POST' })).status).toBe(403)
    }
    for (const endpoint of ['token', 'register', 'revoke']) {
      const path = '/api/auth/oauth2/' + endpoint
      expect((await app.request(path, { method: 'POST', headers: { cookie } })).status).toBe(403)
      expect((await app.request(path, { method: 'POST' })).status).toBe(endpoint === 'token' ? 400 : 404)
    }
  })

  it.each(['prompts/compile', 'citations'])('exempts only cookie-free bearer POST on %s', async path => {
    const send = (extra: Record<string, string>, method = 'POST', route = path) =>
      app.request('/api/v1/' + route, { method, headers: { authorization, ...extra } })
    expect((await send({})).status).toBe(204)
    expect((await send({ cookie })).status).toBe(403)
    expect((await send({ cookie, origin })).status).toBe(403)
    expect((await send({ origin: 'https://foreign.example.org' })).status).toBe(403)
    expect((await send({ origin, 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403)
    expect((await send({}, 'PATCH')).status).toBe(403)
    expect((await send({}, 'POST', 'assets')).status).toBe(403)
  })
})

describe.skipIf(!process.env.DATABASE_URL)('attack surfaces on PostgreSQL 17', () => {
  const h = useHarness()
  const techniqueId = randomUUID()
  const domainId = randomUUID()
  const collectionId = randomUUID()
  const assetId = randomUUID()
  const apiKey = newToken()
  const endpoint = 'http://localhost:11434/v1'
  const settings = (input: unknown) => h().app.request('/api/v1/admin/ai', json(h().admin.cookie, input, 'PUT'))

  beforeAll(async () => {
    const { db, admin } = h()
    await db.insert(domains).values({ id: domainId, slug: 'lighting', nameZh: '打光', nameEn: 'Lighting' })
    await db.insert(techniques).values({ id: techniqueId, domainId, code: 'T-1', nameZh: '侧光', nameEn: 'Side light' })
    await db.insert(collections).values({ id: collectionId, ownerId: admin.id, name: 'Protected' })
    await db.insert(assets).values({ id: assetId, ownerId: admin.id, mediaType: 'IMAGE', code: 'A-1', title: 'Original' })
    const configured = await responseBody(await settings({ mode: 'SELF_HOSTED', model: 'local-test', endpoint, apiKey }))
    expect(JSON.stringify(configured).includes(apiKey)).toBe(false)
    expect(configured).toMatchObject({ mode: 'SELF_HOSTED', hasApiKey: true })
  })

  it('cannot replace a bound provider key using only the authentication secret', async () => {
    const { db, admin, config } = h()
    const unconfigured = createApp({ db, config: { ...config, masterEncryptionKey: undefined },
      registerRoutes: registerAdminRoutes })
    const key = () => db.select().from(systemSettings).where(eq(systemSettings.key, 'AI_ENGINE_API_KEY'))
    const before = await key()
    const saved = await unconfigured.request('/api/v1/admin/ai', json(admin.cookie, { endpoint, apiKey: newToken() }, 'PUT'))
    expect(await responseBody(saved, 400)).toMatchObject({ code: 'VALIDATION_ERROR' })
    expect(await key()).toEqual(before)
  })

  it.each(internalHosts)('rejects CLOUD_API settings for %s before saving', async host => {
    const body = await responseBody(await settings({ mode: 'CLOUD_API', endpoint: 'http://' + host + '/v1' }), 400)
    expect(body).toMatchObject({ code: 'SSRF_BLOCKED' })
    const current = await h().app.request('/api/v1/admin/ai', { headers: { cookie: h().admin.cookie } })
    expect(await responseBody(current)).toMatchObject({ mode: 'SELF_HOSTED', endpoint })
  })

  it.each([
    ['SVG', '<svg onload=alert(1)>'], ['HTML', '<html><script>alert(1)</script></html>'], ['JS', 'alert(1);'],
  ])('rejects %s disguised as evil.png at completion', async (_, source) => {
    const { app, alice, db } = h()
    const bytes = Buffer.from(source)
    const upload = await initUpload(app, alice.cookie, bytes, 'evil.png')
    expect((await putUpload(app, alice.cookie, upload, bytes)).status).toBe(204)
    expect(await responseBody(await completeUpload(app, alice.cookie, upload.sessionId), 400))
      .toMatchObject({ code: 'INVALID_FILE_SIGNATURE' })
    const [session] = await db.select().from(uploadSessions).where(eq(uploadSessions.id, upload.sessionId))
    expect(session?.assetId).toBeNull()
  })

  it('binds both signed PUT and completion to Alice, then permanently spends the temp key', async () => {
    const { app, db, storage, alice, bob } = h()
    const upload = await initUpload(app, alice.cookie, png)
    const { sessionId } = upload
    expect([403, 404]).toContain((await putUpload(app, bob.cookie, upload, png)).status)
    expect((await putUpload(app, alice.cookie, upload, png)).status).toBe(204)
    expect([403, 404]).toContain((await completeUpload(app, bob.cookie, sessionId)).status)
    const complete = () => completeUpload(app, alice.cookie, sessionId, { title: sessionId })
    const { asset } = CompleteUploadResponseSchema.parse(await responseBody(await complete(), 201))
    expect(await responseBody(await complete(), 400)).toMatchObject({ code: 'UPLOAD_SESSION_INVALID' })
    expect((await putUpload(app, alice.cookie, upload, png)).status).toBe(400)
    const [spent] = await db.select().from(uploadSessions).where(eq(uploadSessions.id, sessionId))
    expect(spent?.status).toBe('COMPLETED')
    expect(spent?.assetId).toBe(asset.id)
    expect(await storage.headObject(spent!.tmpStorageKey)).toBeNull()
    const rows = await db.select().from(assets).where(eq(assets.title, sessionId))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.id).toBe(asset.id)
    expect(await storage.readBytes(rows[0]!.originalStorageKey!, png.length)).toEqual(png)
  })

  it.each(['IMAGE', 'VIDEO'] as const)('fails a corrupt %s job without losing metadata or original bytes', async mediaType => {
    const { db, storage, alice } = h()
    const { handleMediaBasicJob } = await import('../../apps/worker/src/jobs.js')
    const video = mediaType === 'VIDEO'
    if (video) {
      for (const tool of ['ffprobe', 'ffmpeg']) execFileSync(tool, ['-version'], { stdio: 'ignore', timeout: 5000 })
    }
    const bytes = video ? Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex') : png.subarray(0, 33)
    const id = randomUUID()
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const storageKey = originalAssetKey(id, 1, sha256, video ? 'mp4' : 'png')
    const file = { sha256, sizeBytes: bytes.length, mimeType: video ? 'video/mp4' : 'image/png' }
    const meta = { whySaved: 'Preserve this study', sourceUrl: 'https://example.org/study' }
    await storage.putObject(storageKey, bytes, file.mimeType)
    await db.insert(assets).values({
      id, code: video ? 'A-3' : 'A-2', ownerId: alice.id, mediaType, originalStorageKey: storageKey, ...file, ...meta,
    })
    await db.insert(assetVersions).values({ assetId: id, version: 1, storageKey, createdBy: alice.id, ...file })
    await expect(handleMediaBasicJob(h(), { assetId: id, version: 1 })).rejects.toThrow('MEDIA_PROCESSING_FAILED')
    const [row] = await db.select().from(assets).where(eq(assets.id, id))
    expect(row).toMatchObject({ ...meta, processState: 'FAILED', processError: 'MEDIA_PROCESSING_FAILED', originalStorageKey: storageKey })
    expect(await db.select().from(assetVersions).where(eq(assetVersions.assetId, id)))
      .toMatchObject([{ processState: 'FAILED', storageKey }])
    expect(await storage.readBytes(storageKey, bytes.length)).toEqual(bytes)
  }, 35_000)

  async function expectDenied(id: string, reason: string) {
    const { db } = h()
    expect(await db.select().from(annotations).where(eq(annotations.assetId, id))).toHaveLength(0)
    const logs = await db.select().from(auditLogs).where(and(
      eq(auditLogs.action, 'AI_INFERENCE'), eq(auditLogs.resourceId, id),
    ))
    expect(logs).toMatchObject([{ outcome: 'DENIED', details: { reason } }])
  }

  it('denies enqueue and rejects even a stale claim for an already confidential asset', async () => {
    const { enqueueReadyAsset, handleAiTagJob } = await import('../../apps/worker/src/ai.js')
    const { db, alice, boss, config, storage } = h()
    const id = randomUUID()
    await db.insert(assets).values({
      id, ownerId: alice.id, mediaType: 'IMAGE', code: 'A-4', processState: 'READY', licenseType: 'CONFIDENTIAL',
    })
    const job = { assetId: id, version: 1 }
    expect(await db.transaction(tx => enqueueReadyAsset(tx, job, boss))).toBeNull()
    expect(await handleAiTagJob({ db, storage, masterKey: config.masterEncryptionKey }, job))
      .toEqual({ written: 0, reason: 'CONFIDENTIAL_BLOCKED' })
    await expectDenied(id, 'CONFIDENTIAL_BLOCKED')
  })

  it('re-reads after grid preparation and never sends newly confidential bytes to the model', async () => {
    const { buildVlmGrid } = await import('../../apps/worker/src/ai.js')
    const { db, config, storage } = h()
    const { id } = await readyImage(h(), 'Pre-egress')
    let prepared = 0
    let calls = 0
    const result = await runAssetAiTagging(db, id, 1, {
      masterKey: config.masterEncryptionKey,
      prepareGrid: async (_, maxFrames) => {
        const [file] = await db.select().from(assetVersions).where(eq(assetVersions.assetId, id))
        const image = await storage.readBytes(file!.storageKey, file!.sizeBytes)
        const grid = await buildVlmGrid(image, false, maxFrames)
        prepared++
        await db.update(assets).set({ licenseType: 'CONFIDENTIAL' }).where(eq(assets.id, id))
        return grid
      },
      generateFn: async () => { calls++; return [] },
    })
    expect(prepared).toBe(1)
    expect(calls).toBe(0)
    expect(result).toEqual({ written: 0, reason: 'CONFIDENTIAL_BLOCKED' })
    await expectDenied(id, 'CONFIDENTIAL_BLOCKED')
  }, 20_000)

  it.each(['CONFIDENTIAL', 'ARCHIVED', 'UNCHANGED'] as const)(
    'checks the locked asset after model generation starts (%s)', async state => {
      const { handleAiTagJob } = await import('../../apps/worker/src/ai.js')
      const { db, storage, config } = h()
      const { id } = await readyImage(h(), 'In flight')
      let calls = 0
      // Only the external model is simulated. Commit an independent transaction
      // while its response is pending, then return the same valid annotation in all cases.
      const result = await handleAiTagJob({
        db, storage, masterKey: config.masterEncryptionKey,
        generateFn: async () => {
          calls++
          if (state === 'CONFIDENTIAL') {
            await db.update(assets).set({ licenseType: state }).where(eq(assets.id, id))
          } else if (state === 'ARCHIVED') {
            await db.update(assets).set({ status: state, archivedAt: new Date(), archiveReason: 'Retired' })
              .where(eq(assets.id, id))
          }
          return [{ techniqueId, scopeType: 'WHOLE', startMs: null, endMs: null, note: null, confidence: 1 }]
        },
      }, { assetId: id, version: 1 })
      expect(calls).toBe(1)
      if (state === 'UNCHANGED') {
        expect(result).toEqual({ written: 1, reason: null })
        expect(await db.select().from(annotations).where(eq(annotations.assetId, id)))
          .toMatchObject([{ techniqueId, state: 'AI' }])
      } else {
        const reason = state === 'ARCHIVED' ? 'ASSET_NOT_ELIGIBLE' : 'CONFIDENTIAL_BLOCKED'
        expect(result).toEqual({ written: 0, reason })
        await expectDenied(id, reason)
      }
    }, 20_000)

  it('keeps both key and encrypted envelope out of settings, audit and provider errors', async () => {
    const { app, admin, bob, db, storage, config } = h()
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, 'AI_ENGINE_API_KEY'))
    const encrypted = row?.encryptedSecret
    if (!encrypted || !encrypted.startsWith('v1:')) throw new Error('Missing encrypted API key')
    expect(encrypted.includes(apiKey)).toBe(false)
    expect(row?.value).toEqual({ endpoint })
    const check = (data: unknown) => {
      const wire = JSON.stringify(data)
      for (const secret of [apiKey, encrypted, config.masterEncryptionKey, '"apiKey"', '"encryptedSecret"']) {
        expect(wire.includes(secret), 'sensitive value or field disclosed').toBe(false)
      }
    }
    const { handleAiTagJob } = await import('../../apps/worker/src/ai.js')
    const { id } = await readyImage(h(), 'Provider failure')
    let attempts = 0
    const error = await handleAiTagJob({
      db, storage, masterKey: config.masterEncryptionKey,
      generateFn: async () => { attempts++; throw new Error('provider echoed ' + apiKey) },
    }, { assetId: id, version: 1 }).catch((err: unknown) => err)
    expect(attempts).toBe(1)
    expect(error instanceof Error).toBe(true)
    check(String(error))
    expect(String(error)).toBe('Error: AI_PROVIDER_ERROR')
    for (const path of ['admin/ai', 'settings/instance', 'admin/audit?limit=100']) {
      const cookie = path === 'settings/instance' ? bob.cookie : admin.cookie
      const body = await responseBody(await app.request('/api/v1/' + path, { headers: { cookie } }))
      check(body)
      if (path === 'admin/ai') expect(body).toMatchObject({ hasApiKey: true })
      else if (path === 'settings/instance') expect(body).toMatchObject({ aiEngine: { hasApiKey: true } })
      else expect(body).toMatchObject({ items: expect.arrayContaining([
        expect.objectContaining({ action: 'AI_SETTINGS_UPDATE' }),
        expect.objectContaining({ action: 'AI_INFERENCE', resourceId: id, outcome: 'FAILED', errorCode: 'AI_PROVIDER_ERROR' }),
      ]) })
    }
    const invalid = await responseBody(await settings({ apiKey, endpoint: 'file:///invalid' }), 400)
    check(invalid)
    expect(invalid).toMatchObject({ code: 'VALIDATION_ERROR' })
  }, 20_000)

  describe.each(['missing', 'empty', 'opaque', 'foreign', 'cross-site'])('CSRF rejection for %s', signal => {
    it.each([
      ['POST', 'auth/sign-out', {}],
      ['POST', 'assets', { sourceUrl: 'https://example.org/study' }],
      ['PATCH', 'assets/' + assetId, { title: 'Changed' }],
      ['POST', 'uploads/init', { fileName: 'test.png', mimeType: 'image/png', mediaType: 'IMAGE', sizeBytes: png.length }],
      ['POST', 'techniques/propose', { domainId, nameEn: 'Backlight' }],
      ['POST', 'prompts/compile', { items: [{ assetId }], purpose: 'Study', target: 'IMAGE_GEN' }],
      ['PATCH', 'collections/' + collectionId, { name: 'Changed' }],
      ['DELETE', 'collections/' + collectionId, {}],
      ['POST', 'admin/invites', { email: randomUUID() + '@example.org', role: 'MEMBER' }],
      ['PATCH', 'admin/users/target/role', { role: 'MEMBER' }],
      ['PUT', 'admin/ai', { mode: 'DISABLED' }],
    ] as const)('denies %s /api/v1/%s', async (method, path, body) => {
      const { app, admin, curator, bob } = h()
      const cookie = path === 'auth/sign-out' ? curator.cookie : admin.cookie
      const headers = new Headers({ cookie, 'content-type': 'application/json' })
      if (signal === 'empty') headers.set('Origin', '')
      if (signal === 'opaque') headers.set('Origin', 'null')
      if (signal === 'foreign') headers.set('Origin', 'https://evil.example.org')
      if (signal === 'cross-site') {
        headers.set('Origin', origin)
        headers.set('Sec-Fetch-Site', 'cross-site')
      }
      const response = await app.request('/api/v1/' + path.replace('/target/', '/' + bob.id + '/'), {
        method, headers, body: JSON.stringify(body),
      })
      expect(response.status).toBe(403)
      expect(response.headers.get('cache-control')).toContain('no-store')
      expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' })
    })
  })
})
