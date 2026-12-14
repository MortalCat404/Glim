import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
    await driver.copyObject(key, dest)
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
it.each([
  new S3StorageDriver({ ...config, secretAccessKey: randomUUID(), region: 'us-east-1', forcePathStyle: true }),
  new AliyunOssStorageDriver({ ...config, accessKeySecret: randomUUID(), region: 'oss-cn-hangzhou' }),
])('signs browser PUT and internal GET separately with $driver', async driver => {
  const upload = new URL((await driver.createTempUploadTarget(target())).uploadUrl)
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
