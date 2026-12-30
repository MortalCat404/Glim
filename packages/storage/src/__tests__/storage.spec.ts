import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AliyunOssStorageDriver, derivativeAssetKey, LocalStorageDriver, originalAssetKey,
  S3StorageDriver, tempUploadKey } from '../index.js'

const sessionId = randomUUID()
const key = tempUploadKey(sessionId, 'random')
const data = Buffer.from('sample-data')
const hash = createHash('sha256').update(data).digest('hex')
const dest = originalAssetKey(sessionId, 1, hash, 'jpg')
const target = () => ({ sessionId, key, sizeBytes: data.length, contentType: 'image/jpeg',
  expiresAt: new Date(Date.now() + 120_000) })

describe('private local object store', () => {
  let root: string
  let driver: LocalStorageDriver
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'glim-store-'))
    driver = new LocalStorageDriver(root, randomBytes(32).toString('hex'))
  })
  afterEach(async () => { await rm(root, { recursive: true, force: true }) })

  it('validates each segment before any filesystem access, including symlink reads and writes', async () => {
    expect(dest).toBe(`assets/originals/${sessionId}/1/${hash}.jpg`)
    expect(() => originalAssetKey(sessionId, 0, hash, 'jpg')).toThrow()
    expect(() => originalAssetKey(sessionId, 1, hash, 'a/b')).toThrow()
    expect(() => derivativeAssetKey('../', 1, 'poster', 'webp')).toThrow()
    for (const bad of ['../escape', '..', '/root', '\\..\\', 'a//b', 'a/./b', 'x%2Fy', 'a\u0000b', 'http://x']) {
      expect(() => tempUploadKey(sessionId, bad)).toThrow()
      await expect(driver.headObject(bad)).rejects.toThrow()
      await expect(driver.putObject(bad, data, '')).rejects.toThrow()
      await expect(driver.resolveAccelRedirect(bad, false)).rejects.toThrow()
    }
    await symlink(tmpdir(), join(root, 'link'))
    await expect(driver.putObject('link/foo', data, '')).rejects.toThrow()
    await expect(driver.readBytes('link/foo', 1)).rejects.toThrow()
    await expect(driver.deleteObject('link')).rejects.toThrow()
  })

  it('binds exp and session to the signed PUT', async () => {
    const response = await driver.createTempUploadTarget(target())
    const url = new URL(response.uploadUrl, 'https://example.org')
    const sig = url.searchParams.get('sig')!
    const exp = url.searchParams.get('exp')!
    expect(url.pathname).toBe(`/api/v1/uploads/${sessionId}/binary`)
    expect(driver.verifyUploadSignature(sessionId, sig, exp)).toBe(true)
    expect(driver.verifyUploadSignature(sessionId, sig, '1')).toBe(false)
    expect(driver.verifyUploadSignature(sessionId, sig, exp + '1')).toBe(false)
    expect(driver.verifyUploadSignature('other', sig, exp)).toBe(false)
    expect(driver.verifyUploadSignature(sessionId, 'xx', exp)).toBe(false)
    await expect(driver.createTempUploadTarget({ ...target(), key: dest })).rejects.toThrow()
  })

  it('streams, bounds ranges, copies immutable originals, transfers files, and deletes idempotently', async () => {
    expect(await driver.headObject(key)).toBeNull()
    const result = await driver.putObject(key, Readable.from([data]), 'image/jpeg')
    expect(await driver.headObject(key)).toEqual(result)
    expect(await driver.readBytes(key, 3)).toEqual(data.subarray(0, 3))
    await expect(driver.getObjectStream(key, { start: 99 })).rejects.toThrow()
    await expect(driver.getObjectStream(key, { start: -1 })).rejects.toThrow()
    const part = await driver.getObjectStream(key, { start: 1, end: 999 })
    expect(part.range).toEqual({ start: 1, end: data.length - 1 })
    expect(await buffer(part.stream)).toEqual(data.subarray(1))
    await expect(driver.copyObject(key, dest, { ifMatch: 'stale' })).rejects.toMatchObject({ status: 412 })
    expect(await driver.headObject(dest)).toBeNull()
    await driver.copyObject(key, dest, { ifMatch: result.etag })
    await expect(driver.putObject(key, data, '')).rejects.toThrow()
    await expect(driver.copyObject(key, dest)).rejects.toThrow()
    const file = join(root, 'copy')
    expect(await driver.downloadToFile(dest, file)).toEqual({ sizeBytes: data.length, sha256: hash })
    expect(await readFile(file)).toEqual(data)
    await driver.uploadFromFile(file, 'preview', 'image/webp')
    expect((await driver.resolveAccelRedirect('preview', true)).headerPath).toBe('/_internal/local-cache/preview')
    expect((await driver.resolveAccelRedirect(dest, false)).headerPath).toBe('/_internal/local-nocache/' + dest)
    await driver.deleteObject(key)
    await driver.deleteObject(key)
    expect(await driver.headObject(key)).toBeNull()
  })

  it('discards interrupted writes without replacing an existing object', async () => {
    await driver.putObject('old', data, '')
    async function* broken() { yield 'short'; throw new Error('interrupted') }
    await expect(driver.putObject('old', Readable.from(broken()), '')).rejects.toThrow('interrupted')
    expect(await readdir(root)).toEqual(['old'])
    expect(await driver.readBytes('old', 1024)).toEqual(data)
  })
})

const config = { bucket: 'glim-test', accessKeyId: randomUUID(), endpoint: 'https://public.example.org',
  internalEndpoint: 'https://internal.example.org' }

it('sends the inspected ETag as an S3 source condition', async () => {
  const driver = new S3StorageDriver({ ...config, secretAccessKey: randomUUID(), region: 'us-east-1' })
  const send = vi.fn().mockResolvedValue({ CopyObjectResult: { ETag: '"new"' } })
  driver['origin'].send = send
  await expect(driver.copyObject(key, dest, { ifMatch: '"source"' })).resolves.toEqual({ etag: '"new"' })
  expect(send.mock.calls[0]![0].input).toMatchObject({
    CopySource: `${config.bucket}/${key}`, Key: dest, CopySourceIfMatch: '"source"', MetadataDirective: 'REPLACE',
  })
})

it('signs only the OSS source precondition, with no destination or double-prefixed header', async () => {
  const driver = new AliyunOssStorageDriver({ ...config, accessKeySecret: randomUUID(), region: 'oss-cn-hangzhou' })
  // Stub only the wire transport so the real SDK builds and signs the request.
  const request = vi.fn().mockResolvedValue({ status: 200, headers: {},
    data: Buffer.from('<CopyObjectResult><ETag>"new"</ETag></CopyObjectResult>') })
  Object.assign(driver['origin'], { urllib: { request } })
  await expect(driver.copyObject(key, dest, { ifMatch: '"source"' })).resolves.toEqual({ etag: '"new"' })
  const [url, params] = request.mock.calls[0]!
  expect(new URL(url).pathname).toBe('/' + dest)
  expect(params.method).toBe('PUT')
  expect(params.headers['x-oss-copy-source']).toBe(`/${config.bucket}/${encodeURIComponent(key)}`)
  expect(params.headers['x-oss-metadata-directive']).toBe('REPLACE')
  expect(Object.keys(params.headers).filter(key => /if-match/i.test(key))).toEqual(['x-oss-copy-source-if-match'])
  expect(params.headers['x-oss-copy-source-if-match']).toBe('"source"')
})
it.each(['s3', 'aliyun-oss'])('requires HTTPS for both %s endpoints except opted-in local hosts', driver => {
  function create(overrides: { endpoint?: string; internalEndpoint?: string; allowInsecureHttp?: boolean }) {
    const options = { ...config, ...overrides }
    return driver === 's3'
      ? new S3StorageDriver({ ...options, secretAccessKey: randomUUID(), region: 'us-east-1' })
      : new AliyunOssStorageDriver({ ...options, accessKeySecret: randomUUID(), region: 'oss-cn-hangzhou' })
  }
  expect(() => create({ endpoint: 'https://s3.example.com' })).not.toThrow()
  for (const endpoint of ['http://s3.example.com', 'http://localhost.example.com', 'http://1.1.1.1',
    'http://169.254.169.254', 'http://[::ffff:127.0.0.1]']) {
    expect(() => create({ endpoint })).toThrow('Invalid storage endpoint')
    expect(() => create({ endpoint, allowInsecureHttp: true })).toThrow('Invalid storage endpoint')
    expect(() => create({ internalEndpoint: endpoint, allowInsecureHttp: true })).toThrow('Invalid storage endpoint')
  }
  const hosts = ['localhost', '127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1']
  // The OSS SDK itself rejects bracketed IPv6 endpoints.
  if (driver === 's3') hosts.push('[::1]', '[fd00::1]')
  for (const host of hosts) {
    const internalEndpoint = 'http://' + host + ':9000'
    expect(() => create({ internalEndpoint })).toThrow('Invalid storage endpoint')
    expect(() => create({ internalEndpoint, allowInsecureHttp: true })).not.toThrow()
  }
})

it.each([
  new S3StorageDriver({ ...config, secretAccessKey: randomUUID(), region: 'us-east-1', forcePathStyle: true }),
  new AliyunOssStorageDriver({ ...config, accessKeySecret: randomUUID(), region: 'oss-cn-hangzhou' }),
])('signs browser PUT and internal GET separately with $driver', async driver => {
  const upload = new URL((await driver.createTempUploadTarget(target())).uploadUrl)
  expect(upload.protocol).toBe('https:')
  expect(upload.hostname.endsWith('public.example.org')).toBe(true)
  expect(upload.pathname.endsWith(key)).toBe(true)
  expect(upload.search).toMatch(/signature=/i)
  expect(upload.search).not.toMatch(/checksum-crc/i)
  for (const cacheable of [true, false]) {
    const { upstreamHost, headerPath } = await driver.resolveAccelRedirect(dest, cacheable)
    expect(upstreamHost?.endsWith('internal.example.org')).toBe(true)
    expect(headerPath.startsWith(`/_internal/upstream-${cacheable ? 'cache' : 'nocache'}/https://`)).toBe(true)
    expect(headerPath).toMatch(/signature=/i)
  }
})
