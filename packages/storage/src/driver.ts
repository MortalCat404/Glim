import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { InitUploadResponse, StorageDriver as StorageDriverType } from '@glim/contracts'
import { checkedKey, tempUploadKey } from './keys.js'

export type { StorageDriverType }
export interface TempUploadParams {
  sessionId: string
  key: string
  contentType: string
  sizeBytes: number
  expiresAt: Date
}
export interface ObjectInfo { sizeBytes: number; etag?: string; contentType?: string }
export interface ByteRange { start: number; end?: number }
export interface ObjectStream {
  stream: Readable
  sizeBytes: number
  contentLength: number
  range?: Required<ByteRange>
  etag: string
}
export interface WriteResult { etag: string; sizeBytes: number }
export interface CopyOptions { ifMatch?: string }
export interface StorageDriver {
  readonly driver: StorageDriverType
  createTempUploadTarget(params: TempUploadParams): Promise<InitUploadResponse>
  headObject(key: string): Promise<ObjectInfo | null>
  readBytes(key: string, maxBytes: number): Promise<Buffer>
  getObjectStream(key: string, range?: ByteRange): Promise<ObjectStream>
  putObject(key: string, body: Buffer | Readable, contentType: string): Promise<WriteResult>
  copyObject(sourceKey: string, destKey: string, options?: CopyOptions): Promise<{ etag: string }>
  deleteObject(key: string): Promise<void>
  downloadToFile(key: string, localPath: string): Promise<{ sizeBytes: number; sha256: string }>
  uploadFromFile(localPath: string, key: string, contentType: string): Promise<WriteResult>
  resolveAccelRedirect(key: string, cacheable: boolean): Promise<{ headerPath: string; upstreamHost?: string } | null>
}

export function rangeHeader(range?: ByteRange) {
  if (!range) return undefined
  const { start, end } = range
  if (!Number.isSafeInteger(start) || start < 0 ||
    (end !== undefined && (!Number.isSafeInteger(end) || end < start))) throw new RangeError('Invalid range')
  return `bytes=${start}-${end ?? ''}`
}

export function uploadTarget(p: TempUploadParams, uploadUrl: string): InitUploadResponse {
  if (p.key !== tempUploadKey(p.sessionId, p.key.split('/').at(-1) ?? '')) throw new Error('Invalid upload target')
  return { sessionId: p.sessionId, method: 'PUT', uploadUrl,
    headers: { 'Content-Type': p.contentType }, expiresAt: p.expiresAt.toISOString() }
}

export function ttl(expiresAt: Date) {
  const seconds = Math.floor((expiresAt.getTime() - Date.now()) / 1000)
  if (!(seconds > 0)) throw new Error('Expired target')
  return seconds
}

export abstract class StreamingDriver {
  abstract getObjectStream(key: string, range?: ByteRange): Promise<ObjectStream>
  abstract putObject(key: string, body: Buffer | Readable, contentType: string, size?: number): Promise<WriteResult>

  async readBytes(key: string, maxBytes: number) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError('Invalid byte limit')
    const { stream } = await this.getObjectStream(key, { start: 0, end: maxBytes - 1 })
    const chunks: Buffer[] = []
    let remaining = maxBytes
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk).subarray(0, remaining)
      chunks.push(bytes)
      remaining -= bytes.length
      if (!remaining) break
    }
    return Buffer.concat(chunks)
  }

  async downloadToFile(key: string, localPath: string) {
    const { stream, sizeBytes } = await this.getObjectStream(key)
    const temp = `${localPath}.${randomUUID()}`
    const hash = createHash('sha256')
    let written = 0
    try {
      await pipeline(stream, new Transform({
        transform(chunk: Buffer, _, done) {
          written += chunk.length
          if (written > sizeBytes) return done(new Error('Invalid object length'))
          hash.update(chunk)
          done(null, chunk)
        },
      }), createWriteStream(temp, { flags: 'wx', mode: 0o600 }))
      if (written !== sizeBytes) throw new Error('Incomplete object')
      await rename(temp, localPath)
      return { sizeBytes, sha256: hash.digest('hex') }
    } finally {
      await rm(temp, { force: true })
    }
  }

  async uploadFromFile(localPath: string, key: string, contentType: string) {
    checkedKey(key)
    const { size } = await stat(localPath)
    const file = createReadStream(localPath)
    try {
      return await this.putObject(key, file, contentType, size)
    } finally {
      file.destroy()
    }
  }
}
