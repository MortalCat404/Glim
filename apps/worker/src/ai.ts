import { createHash } from 'node:crypto'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import {
  assertAssetAiEligible, lockAiEngineEnabled, runAssetAiTagging, type CloudPost, type EligibleAsset, type TaggingOptions,
} from '@glim/ai'
import { UPLOAD_LIMITS_BYTES } from '@glim/contracts'
import { assetVersions, type GlimDbOrTx, type GlimTx } from '@glim/db'
import {
  derivativeKey, enqueueAiTagJob, originalAssetKey, readManifest, type AiTagJobPayload, type StorageDriver,
} from '@glim/storage'
import { and, eq, sql } from 'drizzle-orm'
import { fromDrizzle, type PgBoss } from 'pg-boss'
import sharp from 'sharp'
import { fetchExternalUrl } from './ssrf.js'

// 1. Use the existing READY publication transaction and its asset lock.
export async function enqueueReadyAsset(tx: GlimTx, payload: AiTagJobPayload, boss: PgBoss) {
  if (!await lockAiEngineEnabled(tx)) return null
  const decision = await assertAssetAiEligible(tx, payload.assetId, payload.version)
  if (!decision.eligible) return null
  return enqueueAiTagJob(fromDrizzle(tx, sql), payload, boss)
}

// Reuse the worker's address checks, pinning and response cap. Never redirect
// provider credentials or image bytes, even to another public endpoint.
const cloudPost: CloudPost = async (request, beforeSend) => {
  const body = Buffer.from(await request.arrayBuffer())
  const bytes = await fetchExternalUrl(request.url, { timeoutMs: 60_000, maxBytes: 2 * 1024 * 1024 },
    undefined, async (url, pinned, timeout) => {
      if (request.method !== 'POST' || url.href !== request.url) throw new Error('SSRF_BLOCKED')
      const send = url.protocol === 'https:' ? httpsRequest : httpRequest
      const signal = AbortSignal.any([timeout, request.signal])
      await beforeSend()
      signal.throwIfAborted()
      return new Promise<IncomingMessage>((resolve, reject) => {
        send(url, {
          method: 'POST', agent: false, signal, headers: Object.fromEntries(request.headers),
          family: pinned.family, lookup: (_host, _options, callback) => callback(null, pinned.address, pinned.family),
        }, response => {
          if (response.statusCode === 200) return resolve(response)
          response.destroy()
          reject(new Error('AI_PROVIDER_ERROR'))
        }).on('error', reject).end(body)
      })
    })
  return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'application/json' } })
}

// ffmpeg.ts produces a 5x4 sheet of 192x108 frames in chronological order.
export async function buildVlmGrid(bytes: Buffer, filmstrip: boolean, maxFrames: number) {
  const image = sharp(bytes, { limitInputPixels: 100_000_000, failOn: 'error' }).timeout({ seconds: 30 })
  if (!filmstrip) return image.autoOrient().resize(960, 960, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer()
  const frames = Math.min(9, maxFrames)
  const columns = Math.min(3, frames)
  const tiles = []
  for (let i = 0; i < frames; i++) {
    const index = frames === 1 ? 10 : Math.round(19 * i / (frames - 1))
    const input = await image.clone().extract({
      left: (index % 5) * 192, top: Math.floor(index / 5) * 108, width: 192, height: 108,
    }).png().toBuffer()
    tiles.push({ input, left: (i % columns) * 192, top: Math.floor(i / columns) * 108 })
  }
  return sharp({ create: {
    width: columns * 192, height: Math.ceil(frames / columns) * 108, channels: 3, background: 'black',
  } }).composite(tiles).webp().toBuffer()
}

interface Dependencies {
  db: GlimDbOrTx
  storage: StorageDriver
  masterKey: string
  generateFn?: TaggingOptions['generateFn']
}

async function prepareGrid({ db, storage }: Dependencies, asset: EligibleAsset, maxFrames: number) {
  const [source] = await db.select().from(assetVersions).where(and(
    eq(assetVersions.assetId, asset.id), eq(assetVersions.version, asset.currentVersion),
    eq(assetVersions.processState, 'READY'),
  ))
  if (!source) return null
  const manifest = readManifest(source.derivativesManifest)
  const variant = manifest.filmstrip ? 'filmstrip' : 'poster'
  const derivative = manifest[variant]
  if (derivative && derivative.storageKey !== derivativeKey(asset.id, asset.currentVersion, variant)) {
    throw new Error('Invalid derivative')
  }
  const file = derivative ?? (asset.mediaType === 'IMAGE' ? source : null)
  if (!file) return null
  if (!derivative && (!file.sha256 || file.storageKey !==
    originalAssetKey(asset.id, asset.currentVersion, file.sha256, file.storageKey.split('.').at(-1)!))) {
    throw new Error('Invalid original')
  }
  if (file.sizeBytes < 1 || file.sizeBytes > UPLOAD_LIMITS_BYTES.IMAGE) throw new Error('Invalid size')
  const bytes = await storage.readBytes(file.storageKey, file.sizeBytes)
  if (bytes.length !== file.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    throw new Error('Invalid media')
  }
  return buildVlmGrid(bytes, variant === 'filmstrip', maxFrames)
}

export function handleAiTagJob(deps: Dependencies, payload: AiTagJobPayload) {
  return runAssetAiTagging(deps.db, payload.assetId, payload.version, {
    masterKey: deps.masterKey, cloudPost,
    ...(deps.generateFn && { generateFn: deps.generateFn }),
    ...(payload.requestId && { requestId: payload.requestId }),
    prepareGrid: (asset, maxFrames) => prepareGrid(deps, asset, maxFrames),
  })
}
