import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { constants, createWriteStream, type Stats } from 'node:fs'
import { link, lstat, mkdir, open, realpath, rename, rm, unlink } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { type ByteRange, type CopyOptions, type ObjectStream, rangeHeader, type StorageDriver, StreamingDriver,
  type TempUploadParams, uploadTarget } from './driver.js'
import { checkedKey } from './keys.js'

const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
const info = (s: Stats) => ({ sizeBytes: s.size, etag: `"${s.ino}-${s.size}-${s.mtimeMs}"` })

export class LocalStorageDriver extends StreamingDriver implements StorageDriver {
  readonly driver = 'local'
  constructor(private readonly root: string, private readonly signingSecret?: string) {
    super()
    if (!root || resolve(root) === sep) throw new Error('Unsafe storage root')
  }

  private async path(key: string, create = false) {
    const parts = checkedKey(key).split('/')
    const base = resolve(this.root)
    if (create) await mkdir(base, { recursive: true })
    if ((await lstat(base)).isSymbolicLink()) throw new Error('Unsafe storage root')
    const root = await realpath(base)
    let path = root
    for (const [i, name] of parts.entries()) {
      path = join(path, name)
      if (!path.startsWith(root + sep)) throw new Error('Unsafe storage path')
      const leaf = i === parts.length - 1
      if (create && !leaf) {
        await mkdir(path).catch(e => { if (e.code !== 'EEXIST') throw e })
      }
      const s = await lstat(path).catch(e => {
        if (leaf && create && missing(e)) return null
        throw e
      })
      if (s && (s.isSymbolicLink() || !(leaf ? s.isFile() : s.isDirectory()) ||
        await realpath(path) !== path)) throw new Error('Unsafe storage path')
    }
    return path
  }

  private sign(sessionId: string, exp: string) {
    if (!this.signingSecret) throw new Error('Upload signing unavailable')
    return createHmac('sha256', this.signingSecret).update(`glim:upload:PUT:${sessionId}:${exp}`).digest('hex')
  }

  async createTempUploadTarget(p: TempUploadParams) {
    const exp = String(Math.floor(p.expiresAt.getTime() / 1000))
    return uploadTarget(p, `/api/v1/uploads/${p.sessionId}/binary?sig=${this.sign(p.sessionId, exp)}&exp=${exp}`)
  }

  verifyUploadSignature(sessionId: string, sig: string, exp: string) {
    if (!/^[a-f0-9]{64}$/.test(sig) || !/^\d{1,12}$/.test(exp) || Number(exp) * 1000 <= Date.now()) return false
    return timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(this.sign(sessionId, exp), 'hex'))
  }

  async headObject(key: string) {
    try {
      return info(await lstat(await this.path(key)))
    } catch (e) {
      if (missing(e)) return null
      throw e
    }
  }

  async getObjectStream(key: string, range?: ByteRange): Promise<ObjectStream> {
    rangeHeader(range)
    const file = await open(await this.path(key), constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const meta = info(await file.stat())
      if (!range) return { ...meta, stream: file.createReadStream(), contentLength: meta.sizeBytes }
      const start = range.start
      const end = Math.min(meta.sizeBytes - 1, range.end ?? Infinity)
      if (start > end) throw new RangeError('Unsatisfiable range')
      return { ...meta, stream: file.createReadStream({ start, end }), contentLength: end - start + 1,
        range: { start, end } }
    } catch (e) {
      await file.close()
      throw e
    }
  }

  async putObject(key: string, body: Buffer | Readable, _contentType: string) {
    const dest = await this.path(key, true)
    const temp = join(dirname(dest), `.${randomUUID()}.part`)
    try {
      await pipeline(Buffer.isBuffer(body) ? Readable.from([body]) : body,
        createWriteStream(temp, { flags: 'wx' }))
      const result = info(await lstat(temp))
      // Publish uploads and originals once, even with concurrent writers.
      if (key.startsWith('tmp-uploads/') || key.startsWith('assets/originals/')) await link(temp, dest)
      else await rename(temp, dest)
      return result
    } finally {
      await rm(temp, { force: true })
    }
  }

  async copyObject(sourceKey: string, destKey: string, options?: CopyOptions) {
    checkedKey(destKey)
    const { stream, etag } = await this.getObjectStream(sourceKey)
    try {
      if (options?.ifMatch && options.ifMatch !== etag) {
        throw Object.assign(new Error('Source changed'), { status: 412 })
      }
      return await this.putObject(destKey, stream, 'application/octet-stream')
    } finally {
      stream.destroy()
    }
  }

  async deleteObject(key: string) {
    try {
      await unlink(await this.path(key))
    } catch (e) {
      if (!missing(e)) throw e
    }
  }

  async resolveAccelRedirect(key: string, cacheable: boolean) {
    await this.path(key)
    return { headerPath: `/_internal/local-${cacheable ? 'cache' : 'nocache'}/${key}` }
  }
}
