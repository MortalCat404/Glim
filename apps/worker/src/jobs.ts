import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UPLOAD_LIMITS_BYTES } from '@glim/contracts'
import { computeCompleteness } from '@glim/core/ingest'
import { annotations, assets, assetVersions, domainEvents, type GlimDb, type GlimDbOrTx } from '@glim/db'
import {
  derivativeKey, enqueueMediaJob as sendMediaJob, MEDIA_BASIC_QUEUE, MEDIA_ENHANCE_QUEUE, readManifest,
  type Derivative, type MediaJobPayload, type MediaManifest, type MediaQueueName, type StorageDriver,
} from '@glim/storage'
import { and, eq, isNull, or, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import { fromDrizzle, type PgBoss } from 'pg-boss'
import { enqueueReadyAsset } from './ai.js'
import { detectShotBoundaries, generateClipPreview, processImageFile, processVideoBasicFile } from './ffmpeg.js'
import { summarizeError, workerLogger, type WorkerLogger } from './logger.js'

export { MEDIA_BASIC_QUEUE, MEDIA_ENHANCE_QUEUE, PROC_VERSION, type MediaJobPayload } from '@glim/storage'

export function enqueueMediaJob(txOrPool: GlimDbOrTx | Pool, payload: MediaJobPayload, boss: PgBoss,
  queue: MediaQueueName = MEDIA_BASIC_QUEUE) {
  const db = 'execute' in txOrPool ? fromDrizzle(txOrPool, sql) :
    { executeSql: (text: string, values?: unknown[]) => txOrPool.query(text, values) }
  return sendMediaJob(db, payload, boss, queue)
}

interface JobDeps { db: GlimDb; storage: StorageDriver; boss: PgBoss; logger?: WorkerLogger }

async function store(storage: StorageDriver, job: MediaJobPayload, variant: Derivative, path: string) {
  const storageKey = derivativeKey(job.assetId, job.version, variant)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  const { sizeBytes } = await storage.uploadFromFile(path, storageKey, variant === 'clip_preview' ? 'video/mp4' : 'image/webp')
  return { storageKey, sizeBytes, sha256: hash.digest('hex') }
}

async function processJob({ db, storage, boss, logger = workerLogger }: JobDeps, job: MediaJobPayload, enhance: boolean) {
  const { assetId, version } = job
  const activeVersion = and(eq(assets.id, assetId), eq(assets.status, 'ACTIVE'), eq(assets.currentVersion, version))
  const revision = and(eq(assetVersions.assetId, assetId), eq(assetVersions.version, version))
  const initialWhere = and(
    activeVersion,
    or(
      eq(assets.processState, enhance ? 'READY' : 'PENDING'),
      and(eq(assetVersions.processState, 'PENDING'), sql`(${assetVersions.derivativesManifest}->>'coverOnly')::boolean IS TRUE`),
    ),
  )
  const [row] = await db.select({ media: assets.mediaType, assetState: assets.processState, source: assetVersions })
    .from(assets).innerJoin(assetVersions, revision!).where(initialWhere)
  if (!row) return
  const manifest = readManifest(row.source.derivativesManifest)
  const coverOnly = Boolean(manifest.coverOnly)
  const imageSource = coverOnly || row.media === 'IMAGE'
  if (enhance && imageSource) return
  if (coverOnly) {
    if (row.source.processState !== 'PENDING') return
  } else if (row.assetState !== undefined && row.assetState !== (enhance ? 'READY' : 'PENDING')) {
    return
  }
  if ((manifest.retry ?? 0) !== (job.retry ?? 0) || (enhance && manifest.clip_preview)) return

  const current = coverOnly ? activeVersion : and(activeVersion, eq(assets.processState, enhance ? 'READY' : 'PENDING'))

  // Lock only at publication time. Never hold a database connection during transcoding.
  const publish = async (patch: MediaManifest, result?: Awaited<ReturnType<typeof processImageFile | typeof processVideoBasicFile>>, failed = false) =>
    db.transaction(async tx => {
      const [asset] = await tx.select({
        title: assets.title, whySaved: assets.whySaved, useTags: assets.useTags, styleTags: assets.styleTags,
      }).from(assets).where(current).for('update')
      if (!asset) return
      const [rev] = await tx.select().from(assetVersions).where(revision).for('update')
      if (!rev) return
      const latest = readManifest(rev.derivativesManifest)
      if ((latest.retry ?? 0) !== (job.retry ?? 0) || (enhance && latest.clip_preview)) return
      if (coverOnly && rev.processState !== 'PENDING') return
      const derivativesManifest: MediaManifest = { ...latest, ...patch, ...(coverOnly && { coverOnly: true }) }
      if (enhance && failed) {
        // The basic derivatives remain usable. A later successful retry clears this marker.
        derivativesManifest.enhanceError = 'MEDIA_ENHANCE_FAILED'
        await tx.update(assetVersions).set({ derivativesManifest }).where(revision)
        return
      }
      if (enhance) delete derivativesManifest.enhanceError
      const state = failed
        ? { processState: 'FAILED' as const, processError: 'MEDIA_PROCESSING_FAILED' }
        : { processState: 'READY' as const, processError: null }
      const dimensions = result ? {
        width: result.width, height: result.height, durationMs: result.durationMs, phash: result.phash,
      } : {}
      if (coverOnly) {
        await tx.update(assetVersions).set({
          ...state, ...dimensions, derivativesManifest,
        }).where(revision)
        if (!failed && result) {
          await tx.update(assets).set({
            width: result.width, height: result.height,
            thumbHash: result.thumbHash, dominantColors: result.dominantColors,
            updatedAt: sql`now()`,
          }).where(current)
          await tx.insert(domainEvents).values({ type: 'ASSET_CHANGED', resourceId: assetId })
        }
        return
      }
      const notes = result ? await tx.select({ state: annotations.state }).from(annotations)
        .where(and(eq(annotations.assetId, assetId), isNull(annotations.rejectedAt))) : []
      await tx.update(assets).set({
        ...state, ...dimensions, updatedAt: sql`now()`,
        ...(result && { thumbHash: result.thumbHash, dominantColors: result.dominantColors,
          completeness: computeCompleteness({ ...asset, processState: 'READY' }, notes) }),
      }).where(current)
      await tx.update(assetVersions).set({
        ...state, ...dimensions, derivativesManifest,
      }).where(revision)
      if (result) {
        await tx.insert(domainEvents).values({ type: 'ASSET_CHANGED', resourceId: assetId })
        if (!imageSource) await enqueueMediaJob(tx, job, boss, MEDIA_ENHANCE_QUEUE)
        await enqueueReadyAsset(tx, { assetId, version }, boss)
      }
    })

  let dir: string | undefined
  try {
    dir = await mkdtemp(join(tmpdir(), 'glim-media-'))
    const file = join(dir, 'source')
    const limit = imageSource ? UPLOAD_LIMITS_BYTES.IMAGE : UPLOAD_LIMITS_BYTES.VIDEO
    const object = await storage.headObject(row.source.storageKey)
    if (!object || object.sizeBytes > limit || object.sizeBytes !== row.source.sizeBytes) throw new Error('Invalid size')
    const { sha256, sizeBytes } = await storage.downloadToFile(row.source.storageKey, file)
    if (sizeBytes !== object.sizeBytes || sha256 !== row.source.sha256) throw new Error('Invalid original')
    if (enhance) {
      const shotBoundariesMs = await detectShotBoundaries(file)
      const seconds = (row.source.durationMs ?? 0) / 1000
      const start = Math.min(shotBoundariesMs[0] ? shotBoundariesMs[0] / 1000 : 0, Math.max(0, seconds - 3))
      const path = await generateClipPreview(file, join(dir, 'clip_preview.mp4'), start, 3)
      await publish({ shotBoundariesMs, clip_preview: await store(storage, job, 'clip_preview', path) })
    } else {
      const result = imageSource ? await processImageFile(file, dir) : await processVideoBasicFile(file, dir)
      const patch: MediaManifest = {}
      for (const [variant, path] of Object.entries(result.files)) {
        patch[variant as Derivative] = await store(storage, job, variant as Derivative, path)
      }
      await publish(patch, result)
    }
  } catch (error) {
    logger.error('worker.media_job_failed', {
      assetId,
      version,
      stage: enhance ? 'enhance' : 'basic',
      ...summarizeError(error),
    })
    await publish({}, undefined, true)
    throw new Error('MEDIA_PROCESSING_FAILED')
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true })
  }
}

export function handleMediaBasicJob(deps: JobDeps, payload: MediaJobPayload) {
  return processJob(deps, payload, false)
}

export function handleMediaEnhanceJob(deps: JobDeps, payload: MediaJobPayload) {
  return processJob(deps, payload, true)
}
