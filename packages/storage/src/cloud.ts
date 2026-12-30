import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { BlockList, isIP } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand,
  PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import OSS from 'ali-oss'
import { type ByteRange, type CopyOptions, type ObjectInfo, type ObjectStream, rangeHeader, type StorageDriver,
  StreamingDriver, type TempUploadParams, ttl, uploadTarget } from './driver.js'
import { checkedKey } from './keys.js'

interface CloudConfig {
  bucket: string
  region: string
  endpoint: string
  internalEndpoint?: string
  allowInsecureHttp?: boolean
  accessKeyId: string
}
export interface S3Config extends CloudConfig { secretAccessKey: string; forcePathStyle?: boolean }
export interface OssConfig extends CloudConfig { accessKeySecret: string }

// Only literal LAN/loopback addresses or localhost can opt into plaintext for development.
const localV4 = new BlockList()
localV4.addSubnet('127.0.0.0', 8)
localV4.addSubnet('10.0.0.0', 8)
localV4.addSubnet('172.16.0.0', 12)
localV4.addSubnet('192.168.0.0', 16)
const localV6 = new BlockList()
localV6.addAddress('::1', 'ipv6')
localV6.addSubnet('fc00::', 7, 'ipv6')

function localHost(hostname: string) {
  const address = hostname.replace(/^\[|\]$/g, '')
  switch (isIP(address)) {
    case 4: return localV4.check(address, 'ipv4')
    case 6: return localV6.check(address, 'ipv6')
    default: return address === 'localhost'
  }
}

function endpoint(value: string, allowInsecureHttp?: boolean) {
  const url = new URL(value.includes('://') ? value : `https://${value}`)
  const localHttp = allowInsecureHttp === true && url.protocol === 'http:' && localHost(url.hostname)
  if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password ||
    url.search || url.hash || url.pathname !== '/') throw new Error('Invalid storage endpoint')
  return url.origin
}

function redirect(url: string, cacheable: boolean) {
  return { headerPath: `/_internal/upstream-${cacheable ? 'cache' : 'nocache'}/${url}`,
    upstreamHost: new URL(url).host }
}

function metadata(size: number | undefined, etag?: string, contentType?: string): ObjectInfo {
  if (size === undefined || !Number.isSafeInteger(size) || size < 0) throw new Error('Invalid object size')
  return { sizeBytes: size, ...(etag && { etag }), ...(contentType && { contentType }) }
}

function objectStream(stream: unknown, range: ByteRange | undefined, length?: number,
  etag?: string, contentRange?: string): ObjectStream {
  if (!(stream instanceof Readable)) throw new Error('Missing object stream')
  try {
    const contentLength = metadata(length).sizeBytes
    const props = { stream, contentLength, etag: etag ?? '' }
    if (!range && !contentRange) return { ...props, sizeBytes: contentLength }
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange ?? '')
    if (match && range) {
      const start = Number(match[1])
      const end = Number(match[2])
      const sizeBytes = metadata(Number(match[3])).sizeBytes
      if (start === range.start && end === Math.min(range.end ?? Infinity, sizeBytes - 1)
        && contentLength === end - start + 1) return { ...props, sizeBytes, range: { start, end } }
    }
    throw new Error('Origin failed range validation')
  } catch (e) {
    stream.destroy()
    throw e
  }
}

export class S3StorageDriver extends StreamingDriver implements StorageDriver {
  readonly driver = 's3'
  private readonly browser: S3Client
  private readonly origin: S3Client
  private readonly bucket: string

  constructor(c: S3Config) {
    super()
    this.bucket = c.bucket
    const client = (url: string) => new S3Client({
      region: c.region, endpoint: endpoint(url, c.allowInsecureHttp), forcePathStyle: c.forcePathStyle ?? false,
      credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    })
    this.browser = client(c.endpoint)
    this.origin = client(c.internalEndpoint || c.endpoint)
  }

  private object(key: string) {
    return { Bucket: this.bucket, Key: checkedKey(key) }
  }

  async createTempUploadTarget(p: TempUploadParams) {
    const command = new PutObjectCommand({ ...this.object(p.key), ContentType: p.contentType, ContentLength: p.sizeBytes })
    return uploadTarget(p, await getSignedUrl(this.browser, command, {
      expiresIn: ttl(p.expiresAt), signableHeaders: new Set(['content-type']),
    }))
  }

  async headObject(key: string) {
    try {
      const head = await this.origin.send(new HeadObjectCommand(this.object(key)))
      return metadata(head.ContentLength, head.ETag, head.ContentType)
    } catch (e) {
      if ((e as { $metadata?: { httpStatusCode: number } }).$metadata?.httpStatusCode === 404) return null
      throw e
    }
  }

  async getObjectStream(key: string, range?: ByteRange) {
    const obj = await this.origin.send(new GetObjectCommand({ ...this.object(key), Range: rangeHeader(range) }))
    return objectStream(obj.Body, range, obj.ContentLength, obj.ETag, obj.ContentRange)
  }

  async putObject(key: string, body: Buffer | Readable, contentType: string, size?: number) {
    const object = this.object(key)
    const length = Buffer.isBuffer(body) ? body.length : size
    // Some S3 endpoints reject chunked PUT. Known-size worker files stream directly.
    if (length === undefined) {
      const dir = await mkdtemp(join(tmpdir(), 'glim-s3-'))
      try {
        const file = join(dir, 'body')
        await pipeline(body, createWriteStream(file, { flags: 'wx', mode: 0o600 }))
        return await this.uploadFromFile(file, key, contentType)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    }
    const res = await this.origin.send(new PutObjectCommand({
      ...object, Body: body, ContentType: contentType, ContentLength: length,
    }))
    return { etag: res.ETag ?? '', sizeBytes: length }
  }

  async copyObject(sourceKey: string, destKey: string, options?: CopyOptions) {
    const res = await this.origin.send(new CopyObjectCommand({
      ...this.object(destKey), CopySource: `${this.bucket}/${checkedKey(sourceKey)}`,
      CopySourceIfMatch: options?.ifMatch,
      MetadataDirective: 'REPLACE', ContentType: 'application/octet-stream',
    }))
    return { etag: res.CopyObjectResult?.ETag ?? '' }
  }

  async deleteObject(key: string) {
    await this.origin.send(new DeleteObjectCommand(this.object(key)))
  }

  async resolveAccelRedirect(key: string, cacheable: boolean) {
    const url = await getSignedUrl(this.origin, new GetObjectCommand(this.object(key)), { expiresIn: 120 })
    return redirect(url, cacheable)
  }
}

type Headers = Record<string, string>
// ali-oss 6.23 copy() prefixes every supplied header and retains the original.
// Use the same signed XML transport directly to condition only the source.
interface OssCopyClient {
  _getSourceName(key: string): string
  request(params: {
    method: 'PUT'; object: string; bucket: string; headers: Headers; xmlResponse: true; successStatuses: [200]
  }): Promise<{ data: { ETag?: string } }>
}

export class AliyunOssStorageDriver extends StreamingDriver implements StorageDriver {
  readonly driver = 'aliyun-oss'
  private readonly browser: OSS
  private readonly origin: OSS
  private readonly bucket: string

  constructor(c: OssConfig) {
    super()
    this.bucket = c.bucket
    const client = (url: string) => new OSS({
      region: c.region, bucket: c.bucket, endpoint: endpoint(url, c.allowInsecureHttp), authorizationV4: true,
      accessKeyId: c.accessKeyId, accessKeySecret: c.accessKeySecret,
    })
    this.browser = client(c.endpoint)
    this.origin = client(c.internalEndpoint || c.endpoint)
  }

  async createTempUploadTarget(p: TempUploadParams) {
    return uploadTarget(p, await this.browser.signatureUrlV4('PUT', ttl(p.expiresAt),
      { headers: { 'Content-Type': p.contentType } }, checkedKey(p.key)))
  }

  async headObject(key: string) {
    try {
      const { res } = await this.origin.head(checkedKey(key))
      const h = res.headers as Headers
      return metadata(Number(h['content-length']), h.etag, h['content-type'])
    } catch (e) {
      if ((e as { status?: number }).status === 404) return null
      throw e
    }
  }

  async getObjectStream(key: string, range?: ByteRange) {
    const { stream, res } = await this.origin.getStream(checkedKey(key),
      { headers: range ? { Range: rangeHeader(range) } : {} })
    const h = res.headers as Headers
    return objectStream(stream, range, Number(h['content-length']), h.etag, h['content-range'])
  }

  async putObject(key: string, body: Buffer | Readable, contentType: string, size?: number) {
    const options = { mime: contentType, contentLength: size }
    const { res } = await this.origin.put(checkedKey(key), body, options)
    const length = Buffer.isBuffer(body) ? body.length : size
    return { etag: (res.headers as Headers).etag ?? '',
      sizeBytes: length ?? metadata((await this.headObject(key))?.sizeBytes).sizeBytes }
  }

  async copyObject(sourceKey: string, destKey: string, options?: CopyOptions) {
    const client = this.origin as OSS & OssCopyClient
    const { data } = await client.request({
      method: 'PUT', bucket: this.bucket, object: checkedKey(destKey), xmlResponse: true, successStatuses: [200],
      headers: {
        'x-oss-copy-source': client._getSourceName(checkedKey(sourceKey)),
        'x-oss-metadata-directive': 'REPLACE',
        ...(options?.ifMatch && { 'x-oss-copy-source-if-match': options.ifMatch }),
      },
    })
    if (!data?.ETag) throw new Error('Invalid OSS copy response')
    return { etag: data.ETag }
  }

  async deleteObject(key: string) {
    await this.origin.delete(checkedKey(key))
  }

  async resolveAccelRedirect(key: string, cacheable: boolean) {
    return redirect(await this.origin.signatureUrlV4('GET', 120, {}, checkedKey(key)), cacheable)
  }
}
