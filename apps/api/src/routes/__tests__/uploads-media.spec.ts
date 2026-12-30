import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { CompleteUploadResponseSchema, InitUploadResponseSchema, UserDtoSchema, type InitUploadResponse } from '@glim/contracts'
import { auditService } from '@glim/core/audit'
import { agentGrants, assets, assetVersions, auditLogs, createDb, domainEvents, oauthAccessTokens, oauthClients,
  spaceMembers, spaces, uploadSessions, users, type GlimDb } from '@glim/db'
import { createMediaQueues, derivativeKey, enqueueMediaJob, LocalStorageDriver, MEDIA_BASIC_QUEUE,
  MEDIA_ENHANCE_QUEUE, readManifest, type MediaJobPayload, type StorageDriver } from '@glim/storage'
import { eq, sql, type SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { fromDrizzle, PgBoss } from 'pg-boss'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, type ApiApp } from '../../app.js'
import { AuthError, hashToken, newToken } from '../../auth/common.js'
import * as middleware from '../../auth/middleware.js'
import { bootstrapAdmin } from '../../cli/bootstrap-admin.js'
import { mediaRoutes } from '../index.js'
import { parseRange } from '../media.js'

const config = { appOrigin: 'https://glim.example.org', authSecret: newToken() }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQYlWPYbKlBEDGMKgIADsxngRbYbGgAAAAASUVORK5CYII=', 'base64')
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const json = (cookie: string, data = {}): RequestInit => ({
  method: 'POST', headers: { cookie, 'Content-Type': 'application/json', origin: config.appOrigin },
  body: JSON.stringify(data),
})
const image = { mediaType: 'IMAGE', mimeType: 'image/png', fileName: 'test.png', sizeBytes: png.length }
const upload = '/api/v1/uploads/'
const completeUrl = (id: string) => `${upload}${id}/complete`
const media = (id: string, variant = 'poster') => `/media/${id}/${variant}/1`

// Exercise the actual worker source without making it an API build dependency.
type Processor = (deps: { db: GlimDb; storage: LocalStorageDriver; boss: PgBoss }, job: MediaJobPayload) => Promise<void>
const workerEntry = new URL('../../../../worker/src/jobs.ts', import.meta.url).href
const { handleMediaBasicJob, handleMediaEnhanceJob }: Record<'handleMediaBasicJob' | 'handleMediaEnhanceJob', Processor>
  = await import(workerEntry)

describe('gateway without PostgreSQL', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('bounds single byte, open and suffix ranges, refusing malformed or multiple ranges', () => {
    expect(parseRange('bytes=2-2', 12)).toEqual({ start: 2, end: 2 })
    expect(parseRange('bytes=4-', 12)).toEqual({ start: 4, end: 11 })
    expect(parseRange('bytes=-2', 12)).toEqual({ start: 10, end: 11 })
    expect(parseRange('bytes=1-99', 12)).toEqual({ start: 1, end: 11 })
    for (const invalid of ['bytes=-', 'bytes=-0', 'bytes=2-1', 'bytes=12-', 'bytes=1-2,4-6', 'foo']) {
      expect(parseRange(invalid, 12)).toBeNull()
    }
  })

  it('uses real Hono GET/HEAD dispatch and local streams, authorizing before any 304 or acceleration', async () => {
    const root = await mkdtemp(join(tmpdir(), 'glim-direct-'))
    const storage = new LocalStorageDriver(root, config.authSecret)
    const id = randomUUID()
    const key = derivativeKey(id, 1, 'poster')
    const digest = sha256(png)
    const asset = { id, ownerId: 'owner', spaceType: 'TEAM_PUBLIC', spaceId: null,
      licenseType: 'INTERNAL_ORIGINAL', status: 'ACTIVE' }
    const revision = { derivativesManifest: { poster: { storageKey: key, sha256: digest, sizeBytes: png.length } } }
    const select = { from: () => select, innerJoin: () => select, leftJoin: () => select,
      where: async () => [{ asset, revision, embargo: null }] }
    const db = { select: () => select, transaction: (fn: (tx: unknown) => unknown) => fn({}) } as unknown as GlimDb
    const audit = vi.spyOn(auditService, 'record').mockResolvedValue({} as never)
    const auth = vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue({
      type: 'web', userId: 'owner', status: 'ACTIVE', role: 'MEMBER', projectSpaceIds: [],
    })
    const boss = new PgBoss('postgresql://localhost/test')
    const app = createApp({ db, config, registerRoutes: mediaRoutes({ storage, boss }) })
    const proxy = createApp({ db, config, registerRoutes: mediaRoutes({ storage, boss, accelMode: 'nginx' }) })
    try {
      await storage.putObject(key, png, 'image/webp')
      const get = await app.request(media(id), { headers: { 'X-Glim-Proxy': 'nginx' } })
      expect(get.headers.has('X-Accel-Redirect')).toBe(false)
      expect(Buffer.from(await get.arrayBuffer())).toEqual(png)
      const headers = { 'If-None-Match': `"${digest}"` }
      expect((await app.request(media(id), { headers })).status).toBe(304)
      const accel = await proxy.request(media(id))
      expect(accel.headers.get('X-Accel-Redirect')).toBe('/_internal/local-cache/' + key)
      expect(accel.headers.get('ETag')).toBe(headers['If-None-Match'])
      expect(accel.body).toBeNull()
      const head = await app.request(media(id), { method: 'HEAD', headers: { Range: 'bytes=0-6' } })
      expect(head.status).toBe(206)
      expect(head.headers.get('Content-Length')).toBe('7')
      expect(head.body).toBeNull()
      asset.spaceType = 'PERSONAL_DRAFT'
      expect((await proxy.request(media(id))).headers.get('X-Accel-Redirect')).toBe('/_internal/local-nocache/' + key)
      const wildcard = await proxy.request(media(id), { headers: { 'If-None-Match': '*' } })
      expect(wildcard.headers.has('X-Accel-Redirect')).toBe(false)
      expect(Buffer.from(await wildcard.arrayBuffer())).toEqual(png)
      const draft = await app.request(media(id), { headers })
      expect(draft.headers.get('Cache-Control')).toBe('private, no-store')
      expect(draft.status).toBe(200)
      await draft.arrayBuffer()
      auth.mockRejectedValue(new AuthError('ACCOUNT_DISABLED', 403))
      const denied = await app.request(media(id), { headers, method: 'HEAD' })
      expect(denied.status).toBe(403)
      expect(denied.headers.get('Cache-Control')).toBe('private, no-store')
      expect(audit).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ action: 'MEDIA_READ', outcome: 'DENIED' }))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('rejects unsafe signatures and aborts a chunked PUT without leaving a partial object', async () => {
    const root = await mkdtemp(join(tmpdir(), 'glim-upload-'))
    const storage = new LocalStorageDriver(root, config.authSecret)
    const sessionId = randomUUID()
    const key = `tmp-uploads/${sessionId}/fixture`
    const expiresAt = new Date(Date.now() + 60_000)
    const row = { ...image, id: sessionId, tmpStorageKey: key, storageDriver: 'local',
      expiresAt, ownerId: 'owner', status: 'INITIATED' }
    const db = { select: () => ({ from: () => ({ where: async () => [row] }) }) } as unknown as GlimDb
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue({
      type: 'web', userId: 'owner', status: 'ACTIVE', role: 'MEMBER', projectSpaceIds: [],
    })
    const app = createApp({ db, config, registerRoutes: mediaRoutes({ storage, boss: new PgBoss('postgresql://localhost/test') }) })
    try {
      const signed = await storage.createTempUploadTarget({ sessionId, key, expiresAt,
        contentType: image.mimeType, sizeBytes: image.sizeBytes })
      const chunks = new ReadableStream({ start(controller) {
        controller.enqueue(png)
        controller.enqueue(png)
        controller.close()
      } })
      const options = { method: 'PUT', headers: { origin: config.appOrigin }, body: chunks, duplex: 'half' as const }
      const request = new Request(config.appOrigin + signed.uploadUrl, options)
      const response = await app.request(request)
      expect(response.status).toBe(413)
      expect(await storage.headObject(key)).toBeNull()
      for (const mimeType of ['image/svg+xml', 'text/html', 'application/javascript', 'application/x-msdownload']) {
        const result = await app.request(upload + 'init', json('', { ...image, mimeType }))
        expect(result.status).toBe(415)
      }
      row.status = 'UPLOADED'
      const blocked = await app.request(completeUrl(sessionId), json('', { sourceUrl: 'http://localhost/x' }))
      expect(blocked.status).toBe(400)
      expect(await blocked.json()).toMatchObject({ code: 'SSRF_BLOCKED' })
      for (const bytes of [Buffer.from('<svg/>'), Buffer.from('7f454c46', 'hex'), Buffer.from('feedfacf', 'hex'),
        Buffer.from('504b0304', 'hex'), Buffer.from('<html>'), png]) {
        if (bytes === png) row.fileName = 'spoofed.html'
        await storage.putObject(key, bytes, image.mimeType)
        const result = await app.request(completeUrl(sessionId), json(''))
        expect(result.status).toBe(400)
        expect(await result.json()).toMatchObject({ code: 'INVALID_FILE_SIGNATURE' })
        await storage.deleteObject(key)
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('routes the actual pg-boss INSERT through Drizzle and fails closed on a suppressed insert', async () => {
    // Offline stand-in for pg-boss 12.42 catalog queries only. Exercise its real SQL generator.
    const catalog = vi.fn(async (_text: string) => ({
      rows: [{ name: MEDIA_BASIC_QUEUE, version: 49, table: 'job_common', policy: 'exclusive' }],
    }))
    const boss = new PgBoss({ migrate: false, schedule: false, supervise: false, db: { executeSql: catalog } })
    const execute = vi.fn(async (_query: SQL) => ({ rows: [{ id: randomUUID() }] }))
    const adapter = fromDrizzle({ execute }, sql)
    const payload = { assetId: randomUUID(), version: 1 }
    try {
      await boss.start()
      await enqueueMediaJob(adapter, payload, boss)
      expect(execute).toHaveBeenCalledOnce()
      const query = new PgDialect().sqlToQuery(execute.mock.calls[0]![0])
      expect(query.sql).toContain('INSERT INTO pgboss.job_common')
      expect(JSON.parse(String(query.params[0]))).toMatchObject([{
        data: payload, name: MEDIA_BASIC_QUEUE, singletonKey: `${payload.assetId}:1:media-basic:v1`,
      }])
      expect(catalog.mock.calls.some(([text]) => text.includes('INSERT INTO pgboss.job_common'))).toBe(false)
      execute.mockResolvedValueOnce({ rows: [] })
      await expect(enqueueMediaJob(adapter, payload, boss)).rejects.toThrow('not inserted')
    } finally {
      await boss.stop()
    }
  })

  function cloudUpload(etag = '"inspected"') {
    const id = randomUUID()
    const owner = { id: 'owner', status: 'ACTIVE', role: 'MEMBER' } as const
    const bytes = Buffer.concat([png, Buffer.alloc(65536)])
    const row = { ...image, id, tmpStorageKey: `tmp-uploads/${id}/fixture`, storageDriver: 's3',
      sizeBytes: bytes.length, declaredSha256: sha256(bytes), ownerId: owner.id, status: 'INITIATED',
      expiresAt: new Date(Date.now() + 60_000) }
    const object = (data: Buffer) => ({ stream: Readable.from([data.subarray(0, 5), data.subarray(5)]),
      sizeBytes: data.length, contentLength: data.length, etag })
    const storage = {
      driver: 's3', getObjectStream: vi.fn(async (_key: string) => object(bytes)),
      copyObject: vi.fn().mockResolvedValue({ etag: '"dest"' }), deleteObject: vi.fn().mockResolvedValue(undefined),
    }
    const writes = new Map<unknown, Record<string, unknown>>()
    const insert = (table: unknown) => ({ values: (data: Record<string, unknown>) => {
      writes.set(table, data)
      return { returning: () => [{
        ...data, origin: 'TEAM', status: 'ACTIVE', useTags: [], styleTags: [], licenseInfo: null,
        motionParams: null, motionCode: null, motionIdea: null, processError: null, width: null, height: null,
        durationMs: null, phash: null, thumbHash: null, dominantColors: [], isFeatured: false,
        citationCount: 0, createdAt: new Date(), updatedAt: new Date(),
      }] }
    } })
    const db = {
      select: () => ({ from: (table: unknown) => ({ where: () => table === uploadSessions ? [row] :
        table === users ? { for: () => [owner] } : [] }) }),
      transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(db)),
      update: (table: unknown) => ({ set: (data: Record<string, unknown>) => {
        writes.set(table, { ...writes.get(table), ...data })
        return { where: () => ({ returning: () => [{ id }] }) }
      } }), insert,
    }
    vi.spyOn(auditService, 'record').mockResolvedValue({} as never)
    vi.spyOn(middleware, 'resolveWebActor').mockResolvedValue({
      type: 'web', userId: owner.id, status: owner.status, role: owner.role, projectSpaceIds: [],
    })
    const boss = new PgBoss('postgresql://localhost/test')
    vi.spyOn(boss, 'send').mockResolvedValue(randomUUID())
    const app = createApp({ db: db as unknown as GlimDb, config,
      registerRoutes: mediaRoutes({ storage: storage as unknown as StorageDriver, boss }) })
    const complete = () => app.request(completeUrl(id), json('', { title: '光影交错', etag: '"untrusted"' }))
    return { db, row, storage, bytes, object, complete, writes }
  }

  it('binds cloud COPY to the single inspected GET and never trusts the client ETag', async () => {
    const { writes, row, storage, complete } = cloudUpload()
    const response = await complete()
    expect(response.status).toBe(201)
    const { asset } = CompleteUploadResponseSchema.parse(await response.json())
    expect(asset.sha256).toBe(row.declaredSha256)
    expect(storage.getObjectStream.mock.calls).toEqual([[row.tmpStorageKey]])
    expect(storage.copyObject).toHaveBeenCalledWith(row.tmpStorageKey,
      `assets/originals/${asset.id}/1/${asset.sha256}.png`, { ifMatch: '"inspected"' })
    expect(writes.get(domainEvents)).toEqual({ type: 'ASSET_CHANGED', resourceId: asset.id })
    const indexed = writes.get(assets)!
    expect(String(indexed.searchTokens).split(' ')).toEqual(expect.arrayContaining(['影交', asset.code.toLowerCase()]))
    expect(new PgDialect().sqlToQuery(indexed.searchVector as SQL).params).toEqual([indexed.searchTokens])
  })

  it.each([{ status: 412 }, { $metadata: { httpStatusCode: 412 } }, { name: 'PreconditionFailed' },
    { code: 'PreconditionFailed' }])('fails closed on a changed cloud source %j', async error => {
    const { db, storage, complete } = cloudUpload()
    storage.copyObject.mockRejectedValueOnce(error)
    const response = await complete()
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'INVALID_FILE_SIGNATURE' })
    expect(db.transaction).not.toHaveBeenCalled()
    expect(storage.getObjectStream).toHaveBeenCalledOnce()
  })

  it('rechecks the entire immutable copy when the cloud returns no ETag', async () => {
    const { db, storage, row, complete, object, bytes } = cloudUpload('')
    const changed = Buffer.from(bytes)
    changed[changed.length - 1] = 1
    storage.getObjectStream.mockResolvedValueOnce(object(bytes)).mockResolvedValueOnce(object(changed))
    expect(await (await complete()).json()).toMatchObject({ code: 'INVALID_FILE_SIGNATURE' })
    const dest = storage.copyObject.mock.calls[0]![1]
    expect(storage.getObjectStream.mock.calls).toEqual([[row.tmpStorageKey], [dest]])
    expect(storage.deleteObject).toHaveBeenCalledWith(dest)
    expect(db.transaction).not.toHaveBeenCalled()
    expect((await complete()).status).toBe(201)
    expect(storage.getObjectStream).toHaveBeenCalledTimes(4)
  })

  it('records the verified length when the object is smaller than the declared limit', async () => {
    const { storage, complete, bytes, row, writes } = cloudUpload()
    row.sizeBytes = bytes.length + 1
    expect((await complete()).status).toBe(201)
    expect(writes.get(uploadSessions)).toMatchObject({ actualSizeBytes: bytes.length })
    expect(writes.get(assets)).toMatchObject({ sizeBytes: bytes.length })
    expect(writes.get(assetVersions)).toMatchObject({ sizeBytes: bytes.length })
    expect(storage.getObjectStream.mock.calls).toEqual([[row.tmpStorageKey]])
  })

  it('rejects an object above the declared limit before consuming the stream', async () => {
    const { storage, complete, object, bytes, row } = cloudUpload()
    row.sizeBytes = bytes.length - 1
    const source = object(bytes)
    storage.getObjectStream.mockResolvedValueOnce(source)
    const response = await complete()
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ code: 'FILE_TOO_LARGE' })
    expect(source.stream.destroyed).toBe(true)
    expect(source.stream.readableDidRead).toBe(false)
    expect(storage.copyObject).not.toHaveBeenCalled()
  })

  it('rejects a local object whose length differs from the recorded PUT', async () => {
    const { storage, complete, bytes, row } = cloudUpload()
    storage.driver = 'local'
    Object.assign(row, { storageDriver: 'local', status: 'UPLOADED', actualSizeBytes: bytes.length - 1 })
    expect(await (await complete()).json()).toMatchObject({ code: 'INVALID_FILE_SIGNATURE' })
    expect(storage.copyObject).not.toHaveBeenCalled()
  })

  it('rejects a missing, short, empty or digest-mismatched object before copy', async () => {
    const { storage, complete, object, bytes, row } = cloudUpload()
    storage.getObjectStream.mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 } })
      .mockResolvedValueOnce({ ...object(png), sizeBytes: bytes.length })
      .mockResolvedValueOnce(object(Buffer.alloc(0)))
    row.declaredSha256 = sha256(png)
    expect(await (await complete()).json()).toMatchObject({ code: 'UPLOAD_SESSION_INVALID' })
    expect(await (await complete()).json()).toMatchObject({ code: 'INVALID_FILE_SIGNATURE' })
    const empty = await complete()
    expect(empty.status).toBe(413)
    expect(await empty.json()).toMatchObject({ code: 'FILE_TOO_LARGE' })
    expect(await (await complete()).json()).toMatchObject({ code: 'INVALID_FILE_SIGNATURE' })
    expect(storage.copyObject).not.toHaveBeenCalled()
  })
})

describe.skipIf(!process.env.DATABASE_URL)('PostgreSQL 17 uploads, transactional jobs and protected media', () => {
  const suffix = randomUUID().replaceAll('-', '')
  const schema = 'media_' + suffix
  const jobs = 'boss_' + suffix
  let root: string
  let storage: LocalStorageDriver
  let app: ApiApp
  let accelerated: ApiApp
  let db: ReturnType<typeof createDb>
  let boss: PgBoss
  let cookie: string
  let ownerId: string
  let memberCookie: string

  async function accept(link: string, email: string) {
    const res = await app.request('/api/v1/auth/accept-invite', json('', {
      email, token: link.split('/').pop(), name: 'Member', password: newToken(),
    }))
    expect(res.status).toBe(200)
    return { id: UserDtoSchema.parse(await res.json()).id, cookie: res.headers.getSetCookie()[0]!.split(';')[0]! }
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'glim-route-'))
    storage = new LocalStorageDriver(root, config.authSecret)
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
      const sqlText = await readFile(new URL(`${tag}.sql`, migrations), 'utf8')
      await pool.query(sqlText.replaceAll('"public".', `"${schema}".`))
    }
    boss = new PgBoss({ connectionString: url.toString(), schema: jobs, supervise: false, schedule: false })
    await boss.start()
    await createMediaQueues(boss)
    app = createApp({ db, config, registerRoutes: mediaRoutes({ storage, boss }) })
    accelerated = createApp({ db, config, registerRoutes: mediaRoutes({ storage, boss, accelMode: 'nginx' }) })
    const email = randomUUID() + '@example.org'
    const owner = await accept(await bootstrapAdmin(db, config.appOrigin, email, 'Admin'), email)
    cookie = owner.cookie
    ownerId = owner.id
    const memberEmail = randomUUID() + '@example.org'
    const invite = await app.request('/api/v1/admin/invites', json(cookie, { email: memberEmail, role: 'MEMBER' }))
    const { invitePath } = await invite.json() as { invitePath: string }
    memberCookie = (await accept(invitePath, memberEmail)).cookie
  }, 45_000)

  afterAll(async () => {
    try {
      if (boss) await boss.stop()
      if (db) await db.$client.query(`DROP SCHEMA IF EXISTS "${jobs}", "${schema}" CASCADE`)
    } finally {
      if (db) await db.$client.end()
      if (root) await rm(root, { recursive: true, force: true })
    }
  })

  async function init(values = {}, owner = cookie) {
    const response = await app.request(upload + 'init', json(owner, { ...image, ...values }))
    expect(response.status).toBe(201)
    return InitUploadResponseSchema.parse(await response.json())
  }
  const put = (p: InitUploadResponse, bytes = png, owner = cookie) => app.request(p.uploadUrl, {
    method: 'PUT', body: new Uint8Array(bytes), headers: { ...p.headers, cookie: owner, origin: config.appOrigin },
  })
  async function create(bytes = png, fields = {}, metadata = {}, owner = cookie) {
    const p = await init({ ...fields, sizeBytes: bytes.length }, owner)
    expect((await put(p, bytes, owner)).status).toBe(204)
    const res = await app.request(completeUrl(p.sessionId), json(owner, metadata))
    expect(res.status).toBe(201)
    return CompleteUploadResponseSchema.parse(await res.json())
  }
  const getAsset = async (id: string) => (await db.select().from(assets).where(eq(assets.id, id)))[0]!
  const getVersion = async (id: string) => (await db.select().from(assetVersions).where(eq(assetVersions.assetId, id)))[0]!
  async function run(id: string, enhance = false, fail = false) {
    const queue = enhance ? MEDIA_ENHANCE_QUEUE : MEDIA_BASIC_QUEUE
    const [job] = await boss.fetch<MediaJobPayload>(queue, { includeMetadata: true })
    expect(job?.data.assetId).toBe(id)
    const handler = enhance ? handleMediaEnhanceJob : handleMediaBasicJob
    const result = handler({ db, storage, boss }, job!.data)
    if (fail) {
      await expect(result).rejects.toThrow('MEDIA_PROCESSING_FAILED')
      await boss.fail(queue, job!.id)
    } else {
      await result
      await boss.complete(queue, job!.id)
    }
    return job!
  }

  it('requires active ownership and a valid HMAC, rejects overflows, expired sessions and spoofed formats', async () => {
    expect((await app.request(upload + 'init', json('', image))).status).toBe(401)
    for (const mimeType of ['image/svg+xml', 'text/html', 'application/javascript', 'application/xhtml+xml', 'application/x-msdownload']) {
      expect((await app.request(upload + 'init', json(cookie, { ...image, mimeType }))).status).toBe(415)
    }
    expect((await app.request(upload + 'init', json(cookie, { ...image, sizeBytes: 20 * 1024 ** 2 + 1 }))).status).toBe(413)
    const p = await init()
    expect((await put({ ...p, uploadUrl: p.uploadUrl.replace('sig=', 'sig=x') })).status).toBe(403)
    expect((await put(p, png, memberCookie)).status).toBe(403)
    const tooLarge = await put(p, Buffer.concat([png, png]))
    expect(tooLarge.status).toBe(413)
    expect(await tooLarge.json()).toMatchObject({ code: 'FILE_TOO_LARGE' })
    expect((await put(p)).status).toBe(204)
    expect((await put(p)).status).toBe(400)
    expect((await app.request(completeUrl(p.sessionId), json(memberCookie))).status).toBe(403)
    await db.update(uploadSessions).set({ expiresAt: new Date(0) }).where(eq(uploadSessions.id, p.sessionId))
    expect(await (await app.request(completeUrl(p.sessionId), json(cookie))).json()).toMatchObject({ code: 'UPLOAD_SESSION_EXPIRED' })
    for (const bad of ['<svg/>', '<html>invalid</html>', 'PK\u0003\u0004bad', '\x7fELF', '<script>']) {
      const spoof = await init()
      expect((await put(spoof, Buffer.from(bad))).status).toBe(204)
      const res = await app.request(completeUrl(spoof.sessionId), json(cookie))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ code: 'INVALID_FILE_SIGNATURE' })
    }
  })

  it('rolls back a real job, asset and session together on audit failure, then allows exactly one completion', async () => {
    const p = await init({ sizeBytes: png.length + 1 })
    expect((await put(p)).status).toBe(204)
    const complete = () => app.request(completeUrl(p.sessionId), json(cookie, { sessionId: p.sessionId, title: 'Test' }))
    const audit = vi.spyOn(auditService, 'record').mockRejectedValueOnce(new Error('intentional rollback'))
    try { expect((await complete()).status).toBe(500) } finally { audit.mockRestore() }
    expect(await db.select().from(assets)).toHaveLength(0)
    expect(await db.select().from(domainEvents).where(eq(domainEvents.type, 'ASSET_CHANGED'))).toHaveLength(0)
    expect(await boss.findJobs(MEDIA_BASIC_QUEUE)).toHaveLength(0)
    const results = await Promise.all([complete(), complete()])
    expect(results.filter(r => r.status === 201)).toHaveLength(1)
    const { asset } = CompleteUploadResponseSchema.parse(await results.find(r => r.status === 201)!.json())
    expect(asset).toMatchObject({ code: 'A-1001', processState: 'PENDING', sha256: sha256(png), title: 'Test',
      spaceType: 'PERSONAL_DRAFT', licenseType: 'INTERNAL_ORIGINAL' })
    const [session] = await db.select().from(uploadSessions).where(eq(uploadSessions.id, p.sessionId))
    expect(session).toMatchObject({ status: 'COMPLETED', assetId: asset.id, actualSizeBytes: png.length, detectedMimeType: 'image/png' })
    expect(await storage.headObject(session!.tmpStorageKey)).toBeNull()
    expect(await boss.findJobs(MEDIA_BASIC_QUEUE)).toHaveLength(1)
    const events = () => db.select({ type: domainEvents.type }).from(domainEvents)
      .where(eq(domainEvents.resourceId, asset.id))
    expect(await events()).toEqual([{ type: 'ASSET_CHANGED' }])
    expect((await getAsset(asset.id)).completeness).toBe(20)
    expect((await run(asset.id)).singletonKey).toBe(`${asset.id}:1:media-basic:v1`)
    expect(await getAsset(asset.id)).toMatchObject({ processState: 'READY', width: 12, height: 8, completeness: 30 })
    expect(await events()).toEqual([{ type: 'ASSET_CHANGED' }, { type: 'ASSET_CHANGED' }])
    expect((await getVersion(asset.id)).phash).toMatch(/^[01]{64}$/)
    const actions = (await db.select().from(auditLogs)).map(row => row.action)
    expect(actions).toEqual(expect.arrayContaining(['UPLOAD_INIT', 'UPLOAD_COMPLETE', 'ASSET_CREATE']))
  })

  it('serves ranges, HEAD, 304 and accelerated paths only after fresh Web/MCP authorization', async () => {
    const { asset } = await create(png, {}, { spaceType: 'TEAM_PUBLIC' })
    await run(asset.id)
    const path = media(asset.id)
    const get = await app.request(path, { headers: { cookie } })
    const etag = get.headers.get('etag')!
    const bytes = Buffer.from(await get.arrayBuffer())
    expect(etag).toBe(`"${sha256(bytes)}"`)
    expect(get.headers.get('Vary')).toBe('Cookie, Authorization')
    expect(get.headers.get('Cache-Control')).toBe('private, no-cache')
    const headers = { cookie, 'If-None-Match': etag }
    expect((await app.request(path, { headers })).status).toBe(304)
    const head = await app.request(path, { method: 'HEAD', headers: { cookie } })
    expect(head.headers.get('Content-Length')).toBe(String(bytes.length))
    expect(head.body).toBeNull()
    const range = await app.request(path, { headers: { cookie, Range: 'bytes=2-5' } })
    expect(range.status).toBe(206)
    expect(range.headers.get('Content-Range')).toBe(`bytes 2-5/${bytes.length}`)
    expect(Buffer.from(await range.arrayBuffer())).toEqual(bytes.subarray(2, 6))
    expect((await app.request(path, { headers: { cookie, Range: 'bytes=999999-' } })).status).toBe(416)
    const original = await app.request(media(asset.id, 'original'), { headers: { cookie, 'If-None-Match': '*' } })
    expect(original.headers.get('Cache-Control')).toBe('private, no-store')
    expect(original.headers.get('Content-Disposition')).toBe('attachment')
    expect(Buffer.from(await original.arrayBuffer())).toEqual(png)
    for (const variant of ['original', 'poster']) {
      const res = await accelerated.request(media(asset.id, variant), { headers: { cookie } })
      expect(res.headers.get('X-Accel-Redirect')).toContain(variant === 'poster' ? '/local-cache/' : '/local-nocache/')
      expect(res.body).toBeNull()
    }
    expect((await app.request(path, { headers: { 'If-None-Match': etag } })).status).toBe(401)
    const clientId = randomUUID()
    const token = newToken()
    await db.insert(oauthClients).values({ id: clientId, clientId, redirectUris: [] })
    const [grant] = await db.insert(agentGrants).values({ clientId, userId: ownerId, clientName: 'Test', scopes: ['glim:read'] }).returning()
    await db.insert(oauthAccessTokens).values({ clientId, id: randomUUID(), userId: ownerId, token: hashToken(token),
      issuer: config.appOrigin, resources: [config.appOrigin + '/mcp'], grantId: grant!.id, scopes: ['glim:read'],
      expiresAt: new Date(Date.now() + 60_000) })
    const mcp = { 'If-None-Match': etag, Authorization: 'Bearer ' + token }
    expect((await app.request(path, { headers: mcp })).status).toBe(304)
    await db.update(assets).set({ licenseType: 'CONFIDENTIAL' }).where(eq(assets.id, asset.id))
    const missing = await app.request(path, { headers: mcp })
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ code: 'NOT_FOUND' })
    const confidential = await app.request(path, { headers })
    expect(confidential.status).toBe(200)
    expect(confidential.headers.get('Cache-Control')).toBe('private, no-store')
    await confidential.arrayBuffer()
    await db.update(assets).set({ licenseType: 'COMMERCIAL' }).where(eq(assets.id, asset.id))
    await db.update(agentGrants).set({ revokedAt: new Date() }).where(eq(agentGrants.id, grant!.id))
    const revoked = await app.request(path, { method: 'HEAD', headers: mcp })
    expect(revoked.status).toBe(403)
    expect(revoked.headers.get('Cache-Control')).toBe('private, no-store')
    await db.update(users).set({ status: 'DISABLED', disabledAt: new Date() }).where(eq(users.id, ownerId))
    try { expect((await app.request(path, { headers })).status).toBe(403) }
    finally { await db.update(users).set({ status: 'ACTIVE', disabledAt: null }).where(eq(users.id, ownerId)) }
    await db.update(assets).set({ status: 'ARCHIVED', archivedAt: new Date(), archiveReason: 'test' }).where(eq(assets.id, asset.id))
    expect((await app.request(path, { headers })).status).toBe(404)
    expect(await db.select().from(auditLogs).where(eq(auditLogs.outcome, 'DENIED'))).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: 'MEDIA_READ', errorCode: 'GRANT_REVOKED' })]))
  })

  it('keeps private duplicates invisible and never caches drafts', async () => {
    const draft = await create(png, {}, { spaceType: 'PERSONAL_DRAFT' }, memberCookie)
    await run(draft.asset.id)
    const path = media(draft.asset.id)
    expect((await app.request(path, { headers: { cookie } })).status).toBe(404)
    const own = await app.request(path, { headers: { cookie: memberCookie, 'If-None-Match': '*' } })
    expect(own.status).toBe(200)
    expect(own.headers.get('Cache-Control')).toBe('private, no-store')
    await own.arrayBuffer()
    const another = await create()
    expect(another.duplicates.some(d => d.assetId === draft.asset.id)).toBe(false)
    expect(another.duplicates.length).toBeGreaterThan(0)
    await db.update(assets).set({ currentVersion: 2 }).where(eq(assets.id, another.asset.id))
    await run(another.asset.id)
    expect((await getAsset(another.asset.id)).processState).toBe('PENDING')
  })

  it('preserves the original and provenance on failure, and retries exactly once with a new key', async () => {
    const metadata = { spaceType: 'TEAM_PUBLIC', whySaved: 'lighting', sourceUrl: 'https://example.org/source' }
    const jpeg = Buffer.from('ffd8ffe9000000000000', 'hex')
    const { asset } = await create(jpeg, { fileName: 'bad.jpg', mimeType: 'image/jpeg' }, metadata)
    await run(asset.id, false, true)
    const failed = await getAsset(asset.id)
    expect(failed).toMatchObject({ ...metadata, processState: 'FAILED', processError: 'MEDIA_PROCESSING_FAILED' })
    const url = `/api/v1/assets/${asset.id}/retry-processing`
    expect((await app.request(url, json(memberCookie))).status).toBe(403)
    const retries = await Promise.all([app.request(url, json(cookie)), app.request(url, json(cookie))])
    expect(retries.map(r => r.status).sort()).toEqual([202, 409])
    expect(await getAsset(asset.id)).toMatchObject({ ...metadata, processState: 'PENDING', processError: null,
      originalStorageKey: failed.originalStorageKey })
    expect(await storage.readBytes(failed.originalStorageKey!, jpeg.length)).toEqual(jpeg)
    expect((await run(asset.id, false, true)).singletonKey).toBe(`${asset.id}:1:media-basic:v1:retry-1`)
  })

  it('keeps upload attribution private, infers external draft and confidential project defaults', async () => {
    const sourceUrl = 'https://cdn.example.org/clips/sample.mp4?X-Amz-Signature=deadbeef&token=secret123#frag'
    const clean = 'https://cdn.example.org/clips/sample.mp4'
    const spaceId = randomUUID()
    await db.insert(spaces).values({ id: spaceId, slug: 'project', type: 'PROJECT_SPACE', name: 'Project' })
    await db.insert(spaceMembers).values({ spaceId, userId: ownerId })
    for (const [metadata, spaceType, licenseType] of [
      [{ sourceUrl }, 'PERSONAL_DRAFT', 'EXTERNAL_INSPIRATION'],
      [{ sourceUrl, spaceId, spaceType: 'PROJECT_SPACE' }, 'PROJECT_SPACE', 'CONFIDENTIAL'],
    ] as const) {
      const result = await create(png, {}, metadata)
      expect(result.asset).toMatchObject({ spaceType, licenseType, sourceUrl: clean, processState: 'PENDING' })
      expect(result.asset.code).toMatch(/^A-[0-9]{4,7}$/)
      expect(JSON.stringify(result)).not.toMatch(/deadbeef|secret123|X-Amz-Signature|#frag/)
      expect((await getAsset(result.asset.id)).sourceUrl).toBe(sourceUrl.split('#')[0])
      await run(result.asset.id)
    }
  })

  it('publishes a playable recording before the independent enhancement transaction', async () => {
    const path = join(root, 'recording.mp4')
    execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=24:d=3',
      '-c:v', 'libx264', '-threads', '2', path])
    const { asset } = await create(await readFile(path), { mediaType: 'UI_MOTION', mimeType: 'video/mp4', fileName: 'test.mp4' })
    await run(asset.id)
    expect(await getAsset(asset.id)).toMatchObject({ processState: 'READY', motionKind: 'RECORDING' })
    const manifest = readManifest((await getVersion(asset.id)).derivativesManifest)
    expect(manifest.filmstrip).toBeDefined()
    expect(manifest.clip_preview).toBeUndefined()
    const head = vi.spyOn(storage, 'headObject').mockResolvedValueOnce(null)
    try {
      await expect(handleMediaEnhanceJob({ db, storage, boss }, { assetId: asset.id, version: 1 }))
        .rejects.toThrow('MEDIA_PROCESSING_FAILED')
    } finally { head.mockRestore() }
    expect((await getAsset(asset.id)).processState).toBe('READY')
    expect(await getVersion(asset.id)).toMatchObject({
      processState: 'READY', derivativesManifest: { ...manifest, enhanceError: 'MEDIA_ENHANCE_FAILED' },
    })
    await run(asset.id, true)
    const result = readManifest((await getVersion(asset.id)).derivativesManifest)
    expect(result.enhanceError).toBeUndefined()
    expect(result.clip_preview?.sizeBytes).toBeGreaterThan(0)
    expect(result.shotBoundariesMs).toBeInstanceOf(Array)
  })

  it('attaches, replaces, serves and removes custom covers for IDEA/CODE/bookmark assets without breaking READY state', async () => {
    const ideaId = randomUUID()
    await db.insert(assets).values({
      id: ideaId, code: 'A-99001', ownerId, spaceType: 'PERSONAL_DRAFT', licenseType: 'INTERNAL_ORIGINAL',
      mediaType: 'UI_MOTION', motionKind: 'IDEA', motionIdea: { trigger: 'Tap', change: 'Spring', endState: 'Open' },
      title: 'Spring Note', processState: 'READY', currentVersion: 1,
    })

    // Non-owner cannot see or edit a private draft (zero-oracle 404).
    const memberUpload = await init({}, memberCookie)
    expect((await put(memberUpload, png, memberCookie)).status).toBe(204)
    expect((await app.request(`/api/v1/assets/${ideaId}/cover`, {
      ...json(memberCookie, { sessionId: memberUpload.sessionId }), method: 'PUT',
    })).status).toBe(404)

    // Non-image session is rejected (415); regular uploaded IMAGE asset cannot use /cover (409).
    const uploadedImg = await create()
    await run(uploadedImg.asset.id)
    const vidSession = await init({ fileName: 'clip.mp4', mimeType: 'video/mp4', mediaType: 'VIDEO' })
    expect((await put(vidSession, png)).status).toBe(204)
    expect((await app.request(`/api/v1/assets/${ideaId}/cover`, {
      ...json(cookie, { sessionId: vidSession.sessionId }), method: 'PUT',
    })).status).toBe(415)

    const cover1 = await init({ fileName: 'cover.png', sizeBytes: png.length })
    expect((await put(cover1, png)).status).toBe(204)
    expect((await app.request(`/api/v1/assets/${uploadedImg.asset.id}/cover`, {
      ...json(cookie, { sessionId: cover1.sessionId }), method: 'PUT',
    })).status).toBe(409)

    // Attach cover #1 to IDEA draft.
    const set1 = await app.request(`/api/v1/assets/${ideaId}/cover`, {
      ...json(cookie, { sessionId: cover1.sessionId }), method: 'PUT',
    })
    expect(set1.status).toBe(200)
    expect(await set1.json()).toMatchObject({
      id: ideaId, currentVersion: 2, processState: 'READY', sha256: null, thumbHash: null,
    })
    await run(ideaId)
    const after1 = await getAsset(ideaId)
    expect(after1).toMatchObject({ processState: 'READY', sha256: null, currentVersion: 2 })
    expect(after1.thumbHash).toBeTruthy()
    expect(after1.dominantColors.length).toBeGreaterThan(0)
    // Draft cover is protected and never cached.
    const readOwn = await app.request(`/media/${ideaId}/thumb_480/2`, { headers: { cookie } })
    expect(readOwn.status).toBe(200)
    expect(readOwn.headers.get('Cache-Control')).toBe('private, no-store')
    await readOwn.arrayBuffer()
    expect((await app.request(`/media/${ideaId}/thumb_480/2`, { headers: { cookie: memberCookie } })).status).toBe(404)

    // Replace cover with corrupted JPEG: version fails without breaking asset.processState = READY.
    const badJpeg = Buffer.from('ffd8ffe9000000000000', 'hex')
    const badCover = await init({ fileName: 'bad.jpg', mimeType: 'image/jpeg', sizeBytes: badJpeg.length })
    expect((await put(badCover, badJpeg)).status).toBe(204)
    const set2 = await app.request(`/api/v1/assets/${ideaId}/cover`, {
      ...json(cookie, { sessionId: badCover.sessionId }), method: 'PUT',
    })
    expect(set2.status).toBe(200)
    // Superseded version 2 is immediately removed.
    expect((await app.request(`/media/${ideaId}/thumb_480/2`, { headers: { cookie } })).status).toBe(404)
    await run(ideaId, false, true)
    expect((await getAsset(ideaId)).processState).toBe('READY')
    expect((await getVersion(ideaId)).processState).toBe('FAILED')

    // Replace with valid PNG again, then DELETE /cover.
    const cover3 = await init({ fileName: 'cover3.png', sizeBytes: png.length })
    expect((await put(cover3, png)).status).toBe(204)
    expect((await app.request(`/api/v1/assets/${ideaId}/cover`, {
      ...json(cookie, { sessionId: cover3.sessionId }), method: 'PUT',
    })).status).toBe(200)
    await run(ideaId)
    expect((await app.request(`/media/${ideaId}/thumb_480/4`, { headers: { cookie } })).status).toBe(200)

    const del = await app.request(`/api/v1/assets/${ideaId}/cover`, {
      method: 'DELETE', headers: { cookie, origin: config.appOrigin },
    })
    expect(del.status).toBe(200)
    expect(await del.json()).toMatchObject({ id: ideaId, currentVersion: 5, thumbHash: null, dominantColors: [] })
    expect((await app.request(`/media/${ideaId}/thumb_480/4`, { headers: { cookie } })).status).toBe(404)
  })
})
