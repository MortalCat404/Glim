import { createHash, randomUUID } from 'node:crypto'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { crc32 } from 'node:zlib'
import { annotations, assets, assetVersions, domainEvents, type GlimDb } from '@glim/db'
import { LocalStorageDriver, originalAssetKey } from '@glim/storage'
import { execa } from 'execa'
import { PgBoss } from 'pg-boss'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assertLocalPath, computePHash64, detectAdaptiveShots, detectShotBoundaries, generateClipPreview,
  processImageFile, processVideoBasicFile } from '../ffmpeg.js'
import { fetchExternalUrl, isBlockedAddress, validateExternalUrl } from '../ssrf.js'
import { handleMediaBasicJob, handleMediaEnhanceJob } from '../jobs.js'

describe('isolated media commands', () => {
  let dir: string
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'glim-codecs-')) })
  afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

  it('produces actual WebP thumbnails, dimensions, a bit(64) hash, palette and ThumbHash', async () => {
    const file = join(dir, 'image')
    await sharp({ create: { width: 1920, height: 960, channels: 3, background: '#c03020' } }).png().toFile(file)
    const result = await processImageFile(file, dir)
    expect(result).toMatchObject({ width: 1920, height: 960, durationMs: null })
    for (const [path, width] of [[result.files.poster, 1600], [result.files.thumb_480, 480],
      [result.files.thumb_640, 640]] as const) {
      expect(await sharp(path).metadata()).toMatchObject({ format: 'webp', width, height: width / 2 })
    }
    expect(result.phash).toMatch(/^[01]{64}$/)
    expect(await computePHash64(await readFile(result.files.poster))).toBe(result.phash)
    expect(result.dominantColors).toHaveLength(5)
    for (const color of result.dominantColors) expect(color).toMatch(/^#[a-f0-9]{6}$/)
    expect(Buffer.from(result.thumbHash, 'base64').length).toBeGreaterThan(8)
  })

  it('extracts a 20-cell filmstrip, a real cut and a silent fast-start AVC preview', async () => {
    const file = join(dir, 'video.mp4')
    await execa('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=320x180:r=24:d=2',
      '-f', 'lavfi', '-i', 'color=white:s=320x180:r=24:d=2', '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0',
      '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p', file])
    const result = await processVideoBasicFile(file, dir)
    expect(result).toMatchObject({ width: 320, height: 180, durationMs: 4000 })
    expect(result.phash).toMatch(/^[01]{64}$/)
    expect((await sharp(result.files.poster).stats()).channels[0]!.mean).toBeGreaterThan(245)
    expect(await sharp(result.files.filmstrip).metadata()).toMatchObject({ width: 960, height: 432, format: 'webp' })
    const pixels = await sharp(result.files.filmstrip).greyscale().raw().toBuffer()
    expect(pixels[960 * 54 + 96]).toBeLessThan(10)
    expect(pixels[960 * 378 + 864]).toBeGreaterThan(245)
    expect(await detectShotBoundaries(file)).toEqual([2000])
    const clip = await generateClipPreview(file, join(dir, 'clip_preview.mp4'), 1, 2)
    const bytes = await readFile(clip)
    expect(bytes.indexOf('moov')).toBeLessThan(bytes.indexOf('mdat'))
    const { stdout } = await execa('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-of', 'json',
      '-show_entries', 'stream=codec_name,pix_fmt,duration', clip])
    expect(JSON.parse(stdout).streams).toEqual([{ codec_name: 'h264', duration: '2.000000', pix_fmt: 'yuv420p' }])
    await expect(generateClipPreview(file, clip, 0, 6)).rejects.toThrow()
  })

  it.each([
    ['fade-in', 'color=white:s=160x90:r=24:d=4,fade=t=in:st=1:d=1', 255],
    ['one frame', 'color=white:s=160x90:r=24:d=0.04', 255],
    ['all dark', 'color=black:s=160x90:r=24:d=1', 0],
  ] as const)('selects a valid poster for %s', async (_scenario, input, brightness) => {
    const file = join(dir, 'poster-test.mp4')
    await execa('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', input,
      '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p', file])
    const { files } = await processVideoBasicFile(file, dir)
    const mean = (await sharp(files.poster).stats()).channels[0]!.mean
    expect(Math.abs(mean - brightness)).toBeLessThan(10)
  })

  it('rejects remote inputs, playlists, malformed images and video', async () => {
    for (const bad of ['-', 'pipe:0', 'file:///x', 'concat:x|y', 'https://example.org', '/x/../file', '/f%d']) {
      expect(() => assertLocalPath(bad)).toThrow()
    }
    const file = join(dir, 'bad.mp4')
    await writeFile(file, '#EXTM3U\n#EXTINF:1,\nfile:///etc/hosts')
    await expect(processImageFile(file, dir)).rejects.toThrow()
    await expect(processVideoBasicFile(file, dir)).rejects.toThrow()
    await writeFile(file, Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'))
    await expect(detectShotBoundaries(file)).rejects.toThrow()
  })

  it('rejects a huge PNG from its dimensions without decoding the raster', async () => {
    const file = join(dir, 'oversized.png')
    const data = await sharp({ create: { width: 1, height: 1, channels: 3, background: 'red' } }).png().toBuffer()
    data.writeUInt32BE(10_001, 16)
    data.writeUInt32BE(10_000, 20)
    data.writeUInt32BE(crc32(data.subarray(12, 29)), 29)
    await writeFile(file, data)
    await expect(processImageFile(file, dir)).rejects.toThrow(/pixel limit/i)
  })

  it.each(['ready', 'archived-during-upload', 'corrupt'])('publishes only current assets and cleans up on %s', async scenario => {
    const storage = new LocalStorageDriver(dir)
    const job = { assetId: randomUUID(), version: 1 }
    const data = scenario === 'corrupt' ? Buffer.from('broken') :
      await sharp({ create: { width: 16, height: 8, channels: 3, background: 'blue' } }).png().toBuffer()
    const sha256 = createHash('sha256').update(data).digest('hex')
    const storageKey = originalAssetKey(job.assetId, 1, sha256, 'png')
    await storage.putObject(storageKey, data, 'image/png')
    const download = vi.spyOn(storage, 'downloadToFile')
    const uploads = vi.spyOn(storage, 'uploadFromFile')
    const source = { storageKey, sha256, sizeBytes: data.length, derivativesManifest: {} }
    const writes = new Map<unknown, Record<string, unknown>>()
    // Simulate the two row locks after real disk transfers and real Sharp processing.
    const tx = {
      select: () => ({ from: (table: unknown) => ({ where: () => {
        if (table === annotations) return [{ state: 'CONFIRMED' }]
        if (table === assetVersions) return { for: async () => [source] }
        if (table !== assets || scenario === 'archived-during-upload') return { for: async () => [] }
        return { for: async () => [{ id: job.assetId, title: 'Blue' }] }
      } }) }),
      update: (table: unknown) => ({ set: (values: Record<string, unknown>) =>
        ({ where: () => writes.set(table, values) }) }),
      insert: (table: unknown) => ({ values: (values: Record<string, unknown>) => writes.set(table, values) }),
    }
    const db = {
      select: () => ({ from: () => ({ innerJoin: () => ({ where: async () => [{ media: 'IMAGE', source }] }) }) }),
      transaction: (fn: (arg: unknown) => unknown) => fn(tx),
    } as unknown as GlimDb
    const boss = new PgBoss('postgresql://localhost/test')
    const result = handleMediaBasicJob({ db, storage, boss }, job)
    if (scenario === 'corrupt') {
      await expect(result).rejects.toThrow('MEDIA_PROCESSING_FAILED')
      expect(writes.get(assets)).toMatchObject({ processState: 'FAILED', processError: 'MEDIA_PROCESSING_FAILED' })
      expect(writes.get(assetVersions)).toMatchObject({ processState: 'FAILED' })
      expect(writes.has(domainEvents)).toBe(false)
      expect(uploads).not.toHaveBeenCalled()
    } else {
      await result
      expect(uploads).toHaveBeenCalledTimes(3)
      if (scenario === 'archived-during-upload') expect(writes.size).toBe(0)
      else {
        expect(writes.get(assets)).toMatchObject({ processState: 'READY', width: 16, height: 8, completeness: 60 })
        expect(writes.get(domainEvents)).toEqual({ type: 'ASSET_CHANGED', resourceId: job.assetId })
        expect(writes.get(assetVersions)).toMatchObject({ processState: 'READY',
          derivativesManifest: { poster: { sha256: expect.stringMatching(/^[0-9a-f]{64}$/) } } })
      }
    }
    expect(await storage.readBytes(storageKey, data.length)).toEqual(data)
    await expect(access(join(download.mock.calls[0]![1], '..'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('keeps READY and the poster on enhancement failure, then clears only the marker on retry', async () => {
    const storage = new LocalStorageDriver(dir)
    const job = { assetId: randomUUID(), version: 1 }
    const file = join(dir, 'recording.mp4')
    await execa('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=blue:s=160x90:r=24:d=1',
      '-c:v', 'libx264', '-threads', '2', file])
    const bytes = await readFile(file)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const storageKey = originalAssetKey(job.assetId, 1, sha256, 'mp4')
    await storage.putObject(storageKey, bytes, 'video/mp4')
    const asset = { processState: 'READY', processError: null }
    const poster = { storageKey: 'poster', sizeBytes: 100, sha256 }
    const source = { ...asset, storageKey, sha256, sizeBytes: bytes.length, durationMs: 1000,
      derivativesManifest: { poster } }
    const tx = {
      select: () => ({ from: (table: unknown) => ({
        where: () => ({ for: async () => [table === assetVersions ? source : asset] }),
      }) }),
      update: (table: unknown) => ({ set: (values: object) =>
        ({ where: () => Object.assign(table === assetVersions ? source : asset, values) }) }),
    }
    const db = {
      select: () => ({ from: () => ({ innerJoin: () => ({ where: async () => [{ media: 'VIDEO', source }] }) }) }),
      transaction: (fn: (arg: unknown) => unknown) => fn(tx),
    } as unknown as GlimDb
    const deps = { db, storage, boss: new PgBoss('postgresql://localhost/test') }
    vi.spyOn(storage, 'headObject').mockRejectedValueOnce(new Error('private details'))
    await expect(handleMediaEnhanceJob(deps, job)).rejects.toThrow('MEDIA_PROCESSING_FAILED')
    expect(asset).toEqual({ processState: 'READY', processError: null })
    expect(source).toMatchObject({ processState: 'READY', processError: null })
    expect(source.derivativesManifest).toEqual({ poster, enhanceError: 'MEDIA_ENHANCE_FAILED' })
    await handleMediaEnhanceJob(deps, job)
    expect(source.derivativesManifest).toMatchObject({ poster, clip_preview: { sizeBytes: expect.any(Number) } })
    expect(source.derivativesManifest).not.toHaveProperty('enhanceError')
  })

  it('keeps the strongest nearby peak and drops isolated low scores', () => {
    expect(detectAdaptiveShots([{ timeMs: 200, score: 2 }, { timeMs: 700, score: 22 },
      { timeMs: 800, score: 55 }, { timeMs: 3000, score: 20 }])).toEqual([800, 3000])
  })
})

describe('outbound fetch', () => {
  const publicIp = { address: '93.184.216.34', family: 4 }
  const resolver = async () => [publicIp]
  function response(body: string[], location?: string) {
    return Object.assign(Readable.from(body.map(b => Buffer.from(b))), {
      headers: { location }, statusCode: location ? 302 : 200,
    }) as unknown as IncomingMessage
  }

  it('accepts public addresses without letting mapped IPv6 through the IPv4 allow path', async () => {
    for (const ip of ['93.184.216.34', '1.1.1.1', '8.8.8.8', '2606:4700:4700::1111']) {
      expect(isBlockedAddress(ip), ip).toBe(false)
      const pinned = { address: ip, family: ip.includes(':') ? 6 : 4 }
      await expect(validateExternalUrl('https://example.org', async () => [pinned])).resolves.toMatchObject({ pinned })
    }
    for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1',
      '::1', '::ffff:127.0.0.1', '::ffff:169.254.169.254', '::ffff:93.184.216.34', 'fc00::1', 'fe80::1',
      '192.0.2.1', '198.51.100.1', '203.0.113.1', '100::1', '2001:db8::1', 'not-an-ip']) {
      expect(isBlockedAddress(ip), ip).toBe(true)
    }
  })

  it('blocks every local range, IPv4 aliases, mixed DNS replies, credentials and non-HTTP schemes', async () => {
    for (const ip of ['127.0.0.1', '10.0.0.3', '172.31.0.1', '192.168.1.2', '0.1.2.3', '169.254.169.254',
      '100.64.0.1', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', 'ff02::1', '::ffff:8.8.8.8', '::ffff:7f00:1']) {
      expect(isBlockedAddress(ip), ip).toBe(true)
    }
    for (const url of ['file:///foo', 'https://a:b@example.org', 'http://2130706433', 'http://[::ffff:7f00:1]']) {
      await expect(validateExternalUrl(url, resolver)).rejects.toThrow()
    }
    await expect(validateExternalUrl('https://example.org', async () =>
      [publicIp, { address: '::1', family: 6 }])).rejects.toThrow()
    expect(isBlockedAddress('2606:4700:4700::1111')).toBe(false)
  })

  it('pins DNS, revalidates even same-host redirects and enforces redirect, byte and time caps', async () => {
    const url = 'https://example.org'
    const lookup = vi.fn().mockResolvedValueOnce([publicIp]).mockResolvedValue([{ address: '127.0.0.1', family: 4 }])
    const redirect = vi.fn(async () => response([], '/next'))
    await expect(fetchExternalUrl(url, {}, lookup, redirect)).rejects.toThrow('SSRF_BLOCKED')
    expect(redirect).toHaveBeenCalledExactlyOnceWith(new URL(url), publicIp, expect.any(AbortSignal))
    redirect.mockClear()
    await expect(fetchExternalUrl(url, {}, resolver, redirect)).rejects.toThrow('Redirect limit')
    expect(redirect).toHaveBeenCalledTimes(4)
    await expect(fetchExternalUrl(url, { maxBytes: 3 }, resolver, async () => response(['ab', 'cd'])))
      .rejects.toThrow('FILE_TOO_LARGE')
    await expect(fetchExternalUrl(url, { timeoutMs: 10 }, () => new Promise(() => {}))).rejects.toThrow('timeout')
    expect(await fetchExternalUrl(url, {}, resolver, async () => response(['ab', 'cd']))).toEqual(Buffer.from('abcd'))
  })
})
