import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import {
  AssetDtoSchema, CompleteUploadRequestSchema, CompleteUploadResponseSchema,
  InitUploadRequestSchema, InitUploadResponseSchema, SetAssetCoverRequestSchema, UPLOAD_LIMITS_BYTES, type MediaType,
} from '@glim/contracts'
import {
  activeAnnotations, assetSearchFields, computeCompleteness, inferDefaultLicense, IngestError, nextAssetCode,
  normalizeSourceUrl, validateSourceUrlInput,
} from '@glim/core/ingest'
import { buildReadableAssetsWhere, policyService } from '@glim/core/policy'
import { publicSource } from '@glim/core/prompts'
import { assets, assetVersions, domainEvents, spaces, uploadSessions, type GlimDb } from '@glim/db'
import { enqueueMediaJob, LocalStorageDriver, mediaExtensions, originalAssetKey, readManifest, tempUploadKey,
  type ObjectStream, type StorageDriver } from '@glim/storage'
import { and, eq, gt, inArray, ne, sql } from 'drizzle-orm'
import { fileTypeFromBuffer } from 'file-type'
import type { Context, MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { fromDrizzle } from 'pg-boss'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { AuthError, lockActiveUser, projectSpaces, record } from '../auth/common.js'
import { resolveWebActor, type ApiEnv } from '../auth/middleware.js'
import type { MediaServices } from './index.js'

const maxSize = (type: MediaType) => type === 'IMAGE' ? UPLOAD_LIMITS_BYTES.IMAGE : UPLOAD_LIMITS_BYTES.VIDEO
const invalid = () => new AuthError('UPLOAD_SESSION_INVALID')
const signatureError = () => new AuthError('INVALID_FILE_SIGNATURE')
const tooLarge = () => new AuthError('FILE_TOO_LARGE', 413)
const smallBody = bodyLimit({ maxSize: 64 * 1024, onError: () => { throw tooLarge() } })

const completeBody = CompleteUploadRequestSchema.partial({ sessionId: true })
  .refine(p => (p.spaceType === 'PROJECT_SPACE') === Boolean(p.spaceId))

async function body(c: Context) {
  const text = await c.req.text()
  try { return text ? JSON.parse(text) as unknown : {} }
  catch { throw new AuthError('VALIDATION_ERROR') }
}

async function sessionFor(db: GlimDb, storage: StorageDriver, id: string, ownerId: string) {
  const [row] = await db.select().from(uploadSessions).where(eq(uploadSessions.id, z.uuid().parse(id)))
  if (!row || row.storageDriver !== storage.driver) throw invalid()
  if (row.ownerId !== ownerId) throw new AuthError('FORBIDDEN', 403)
  if (row.expiresAt.getTime() <= Date.now() || row.status === 'EXPIRED') throw new AuthError('UPLOAD_SESSION_EXPIRED')
  if (row.status !== 'INITIATED' && row.status !== 'UPLOADED') throw invalid()
  return row
}

async function* bounded(body: ReadableStream<Uint8Array>, limit: number) {
  let bytes = 0
  const reader = body.getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) throw tooLarge()
      yield value
    }
    if (!bytes) throw tooLarge()
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function digest({ stream, sizeBytes }: ObjectStream, expectedSize: number | null, prefix?: Buffer) {
  if (expectedSize != null && sizeBytes !== expectedSize) {
    stream.destroy()
    throw signatureError()
  }
  let bytes = 0
  const hash = createHash('sha256')
  for await (const chunk of stream) {
    if (prefix && bytes < prefix.length) prefix.set(chunk.subarray(0, prefix.length - bytes), bytes)
    bytes += chunk.length
    if (bytes > sizeBytes) throw tooLarge()
    hash.update(chunk)
  }
  if (bytes !== sizeBytes) throw signatureError()
  return hash.digest('hex')
}

async function inspect(storage: StorageDriver, row: typeof uploadSessions.$inferSelect) {
  // The declared size is a ceiling. Read the actual length, ETag and bytes from one GET.
  const maxAllowed = Math.min(row.sizeBytes, maxSize(row.mediaType))
  const source = await storage.getObjectStream(row.tmpStorageKey)
  const { sizeBytes } = source
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxAllowed) {
    source.stream.destroy()
    throw tooLarge()
  }
  const bytes = Buffer.alloc(Math.min(sizeBytes, 64 * 1024))
  const sha256 = await digest(source, storage.driver === 'local' ? row.actualSizeBytes : null, bytes)
  const detected = await fileTypeFromBuffer(bytes).catch(() => undefined)
  const ext = mediaExtensions.get(row.mimeType)
  if (!detected || detected.mime !== row.mimeType || !ext ||
    !ext.includes(extname(row.fileName).slice(1).toLowerCase())) throw signatureError()
  if (row.declaredSha256 && row.declaredSha256.toLowerCase() !== sha256) throw signatureError()
  return { sizeBytes, sha256, etag: source.etag.trim(), mimeType: detected.mime, ext: ext[0]! }
}

// Another completion can commit and remove the temporary object during a read.
function tempReadError(error: unknown): never {
  const e = error as { code?: string; name?: string; status?: number; $metadata?: { httpStatusCode?: number } }
  if (e.code === 'ENOENT' || e.status === 404 || e.$metadata?.httpStatusCode === 404) throw invalid()
  if (e.status === 412 || e.$metadata?.httpStatusCode === 412 ||
    e.code === 'PreconditionFailed' || e.name === 'PreconditionFailed') throw signatureError()
  throw error
}

function isCoverEligible(
  asset: Pick<typeof assets.$inferSelect, 'mediaType' | 'motionKind' | 'sourceUrl' | 'sha256'>,
  versions: readonly Pick<typeof assetVersions.$inferSelect, 'derivativesManifest'>[],
) {
  if (!versions.every(v => Boolean(readManifest(v.derivativesManifest).coverOnly))) return false
  if (asset.mediaType === 'UI_MOTION') return asset.motionKind === 'IDEA' || asset.motionKind === 'CODE'
  return asset.mediaType === 'IMAGE' && Boolean(asset.sourceUrl) && !asset.sha256
}

function collectVersionStorageKeys(versions: readonly Pick<typeof assetVersions.$inferSelect, 'storageKey' | 'derivativesManifest'>[]) {
  const keys = new Set<string>()
  for (const version of versions) {
    if (version.storageKey) keys.add(version.storageKey)
    const manifest = readManifest(version.derivativesManifest)
    for (const variant of ['poster', 'thumb_480', 'thumb_640', 'filmstrip', 'clip_preview'] as const) {
      const key = manifest[variant]?.storageKey
      if (key) keys.add(key)
    }
  }
  return [...keys]
}

export function registerUploads(app: ApiApp, deps: ApiDeps, { storage, boss }: MediaServices) {
  const { db } = deps
  const protect: MiddlewareHandler<ApiEnv> = async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    await next()
  }
  app.use('/api/v1/uploads/*', protect)
  app.post('/api/v1/uploads/init', smallBody, async c => {
    const actor = await resolveWebActor(c, deps)
    const parsed = InitUploadRequestSchema.safeParse(await body(c))
    if (!parsed.success) {
      if (parsed.error.issues.some(i => i.message === 'FILE_TOO_LARGE')) throw tooLarge()
      throw new AuthError('VALIDATION_ERROR')
    }
    const { fileName, sizeBytes, mimeType, mediaType, sha256 } = parsed.data
    if (!mediaExtensions.has(mimeType) || mimeType.startsWith('image/') !== (mediaType === 'IMAGE')) {
      throw new AuthError('UNSUPPORTED_MEDIA_TYPE', 415)
    }
    const id = randomUUID()
    const tmpStorageKey = tempUploadKey(id, randomBytes(32).toString('hex'))
    const expiresAt = new Date(Date.now() + 30 * 60_000)
    const target = InitUploadResponseSchema.parse(await storage.createTempUploadTarget({
      sessionId: id, key: tmpStorageKey, contentType: mimeType, sizeBytes, expiresAt,
    }))
    await db.transaction(async tx => {
      await lockActiveUser(tx, actor.userId)
      await tx.insert(uploadSessions).values({
        id, fileName, sizeBytes, mimeType, mediaType, declaredSha256: sha256 ?? null,
        storageDriver: storage.driver, tmpStorageKey, ownerId: actor.userId, expiresAt,
      })
      await record(tx, 'UPLOAD_INIT', actor.userId, 'UPLOAD_SESSION', id, c.get('requestId'))
    })
    return c.json(target, 201)
  })

  if (storage instanceof LocalStorageDriver) {
    app.put('/api/v1/uploads/:sessionId/binary', async c => {
      const actor = await resolveWebActor(c, deps)
      const id = c.req.param('sessionId')
      if (!storage.verifyUploadSignature(id, c.req.query('sig') ?? '', c.req.query('exp') ?? '')) {
        throw new AuthError('FORBIDDEN', 403)
      }
      const row = await sessionFor(db, storage, id, actor.userId)
      if (row.status !== 'INITIATED') throw invalid()
      const limit = Math.min(maxSize(row.mediaType), row.sizeBytes)
      if (!c.req.raw.body || Number(c.req.header('Content-Length')) > limit) throw tooLarge()
      const input = Readable.from(bounded(c.req.raw.body, limit), { objectMode: false })
      const result = await storage.putObject(row.tmpStorageKey, input, row.mimeType).catch(e => {
        if (e.code === 'EEXIST') throw invalid()
        throw e
      })
      await db.transaction(async tx => {
        await lockActiveUser(tx, actor.userId)
        const [updated] = await tx.update(uploadSessions)
          .set({ status: 'UPLOADED', actualSizeBytes: result.sizeBytes, updatedAt: sql`now()` })
          .where(and(eq(uploadSessions.id, id), eq(uploadSessions.ownerId, actor.userId),
            eq(uploadSessions.status, 'INITIATED'), gt(uploadSessions.expiresAt, sql`now()`)))
          .returning({ id: uploadSessions.id })
        if (!updated) throw invalid()
      })
      return c.body(null, 204)
    })
  }

  app.post('/api/v1/uploads/:sessionId/complete', smallBody, async c => {
    const actor = await resolveWebActor(c, deps)
    const id = c.req.param('sessionId')
    const row = await sessionFor(db, storage, id, actor.userId)
    const input = await body(c)
    try { validateSourceUrlInput(input) } catch (error) {
      if (error instanceof IngestError) throw new AuthError(error.code, error.status)
      throw error
    }
    const meta = completeBody.parse(input)
    if ((meta.sessionId && meta.sessionId !== id) || (storage.driver === 'local' && row.status !== 'UPLOADED')) {
      throw invalid()
    }
    const { sizeBytes, mimeType, sha256, etag, ext } = await inspect(storage, row).catch(tempReadError)
    const assetId = randomUUID()
    const key = originalAssetKey(assetId, 1, sha256, ext)
    const spaceType = meta.spaceType ?? 'PERSONAL_DRAFT'
    const licenseType = meta.licenseType ?? inferDefaultLicense({ spaceType, sourceUrl: meta.sourceUrl })
    const requestId = c.get('requestId')
    let committing = false
    await storage.copyObject(row.tmpStorageKey, key, etag ? { ifMatch: etag } : undefined).catch(tempReadError)
    try {
      // Without a source validator a live presigned PUT can still replace the inspected bytes.
      if (storage.driver !== 'local' && !etag) {
        const copy = await storage.getObjectStream(key)
        if (await digest(copy, sizeBytes) !== sha256) throw signatureError()
      }
      const response = await db.transaction(async tx => {
        const owner = await lockActiveUser(tx, actor.userId)
        const current = { ...actor, role: owner.role, projectSpaceIds: await projectSpaces(tx, owner.id) }
        const target = { id: assetId, status: 'ACTIVE' as const, ownerId: owner.id, spaceType,
          spaceId: meta.spaceId ?? null, licenseType, spaceEmbargoUntil: null }
        if (!policyService.evaluateAsset(current, target).capabilities.canEdit) throw new AuthError('FORBIDDEN', 403)
        if (meta.spaceId) {
          const [space] = await tx.select({ id: spaces.id }).from(spaces)
            .where(and(eq(spaces.id, meta.spaceId), eq(spaces.type, 'PROJECT_SPACE')))
          if (!space) throw new AuthError('NOT_FOUND', 404)
        }
        // asset_id is an immediate FK. Claim the row first and bind the FK after INSERT.
        const [claimed] = await tx.update(uploadSessions).set({
          status: 'COMPLETED', completedAt: sql`now()`, actualSizeBytes: sizeBytes,
          detectedMimeType: mimeType, updatedAt: sql`now()`,
        }).where(and(eq(uploadSessions.id, row.id), eq(uploadSessions.ownerId, owner.id),
          inArray(uploadSessions.status, ['INITIATED', 'UPLOADED']), gt(uploadSessions.expiresAt, sql`now()`)))
          .returning({ id: uploadSessions.id })
        if (!claimed) {
          if (row.expiresAt.getTime() <= Date.now()) throw new AuthError('UPLOAD_SESSION_EXPIRED')
          throw invalid()
        }
        const sourceUrl = meta.sourceUrl ? normalizeSourceUrl(meta.sourceUrl) : null
        const sourceDomain = sourceUrl ? new URL(sourceUrl).hostname : null
        const code = await nextAssetCode(tx)
        const search = await assetSearchFields(tx, { code, title: meta.title, whySaved: meta.whySaved, sourceDomain })
        const completeness = computeCompleteness({ title: meta.title ?? null, whySaved: meta.whySaved ?? null, processState: 'PENDING' }, [])
        const [asset] = await tx.insert(assets).values({
          id: assetId, code, ownerId: owner.id,
          mediaType: row.mediaType, motionKind: row.mediaType === 'UI_MOTION' ? 'RECORDING' : null,
          title: meta.title ?? null, whySaved: meta.whySaved ?? null, sourceUrl,
          sourceDomain, ...search, completeness,
          spaceType, spaceId: target.spaceId, licenseType, originalStorageKey: key, sha256, sizeBytes,
          mimeType, currentVersion: 1, processState: 'PENDING',
        }).returning()
        if (!asset) throw new AuthError('INTERNAL_ERROR', 500)
        await tx.insert(assetVersions).values({ assetId, version: 1, storageKey: key, sha256, sizeBytes,
          mimeType, createdBy: owner.id, processState: 'PENDING' })
        await tx.update(uploadSessions).set({ assetId }).where(eq(uploadSessions.id, claimed.id))
        const matches = await tx.select({ assetId: assets.id, code: assets.code }).from(assets)
          .where(and(buildReadableAssetsWhere(current), eq(assets.sha256, sha256), ne(assets.id, assetId)))
        await enqueueMediaJob(fromDrizzle(tx, sql), { assetId, version: 1 }, boss)
        await tx.insert(domainEvents).values({ type: 'ASSET_CHANGED', resourceId: assetId })
        await record(tx, 'UPLOAD_COMPLETE', owner.id, 'UPLOAD_SESSION', id, requestId)
        await record(tx, 'ASSET_CREATE', owner.id, 'ASSET', assetId, requestId)
        const output = CompleteUploadResponseSchema.parse({
          asset: AssetDtoSchema.strip().parse({ ...asset, sourceUrl: publicSource(asset.sourceUrl), annotations: [],
            createdAt: asset.createdAt.toISOString(), updatedAt: asset.updatedAt.toISOString() }),
          duplicates: matches.map(match => ({ ...match, matchType: 'SHA256', hammingDistance: null })),
        })
        committing = true
        return output
      })
      await storage.deleteObject(row.tmpStorageKey).catch(() => {})
      return c.json(response, 201)
    } catch (error) {
      // A lost COMMIT acknowledgement is ambiguous. Never delete a possibly live original.
      if (!committing) await storage.deleteObject(key).catch(() => {})
      throw error
    }
  })

  app.post('/api/v1/assets/:assetId/retry-processing', protect, smallBody, async c => {
    const actor = await resolveWebActor(c, deps)
    const assetId = z.uuid().parse(c.req.param('assetId'))
    await db.transaction(async tx => {
      const user = await lockActiveUser(tx, actor.userId)
      const [row] = await tx.select({ asset: assets, embargo: spaces.embargoUntil }).from(assets)
        .leftJoin(spaces, eq(assets.spaceId, spaces.id)).where(eq(assets.id, assetId)).for('update', { of: assets })
      if (!row) throw new AuthError('NOT_FOUND', 404)
      const decision = policyService.evaluateAsset({ ...actor, role: user.role,
        projectSpaceIds: await projectSpaces(tx, actor.userId) },
      { ...row.asset, spaceEmbargoUntil: row.embargo?.toISOString() ?? null })
      if (!decision.capabilities.canView) throw new AuthError('NOT_FOUND', 404)
      if (!decision.capabilities.canEdit) throw new AuthError('FORBIDDEN', 403)
      if (row.asset.processState !== 'FAILED') throw new AuthError('CONFLICT', 409)
      const version = row.asset.currentVersion
      const where = and(eq(assetVersions.assetId, assetId), eq(assetVersions.version, version))
      const [revision] = await tx.select().from(assetVersions).where(where).for('update')
      if (!revision) throw new AuthError('CONFLICT', 409)
      const manifest = readManifest(revision.derivativesManifest)
      const retry = (manifest.retry ?? 0) + 1
      const state = { processState: 'PENDING' as const, processError: null }
      await tx.update(assets).set({ ...state, updatedAt: sql`now()` }).where(eq(assets.id, assetId))
      await tx.update(assetVersions).set({ ...state, derivativesManifest: { ...manifest, retry } }).where(where)
      await enqueueMediaJob(fromDrizzle(tx, sql), { assetId, version, retry }, boss)
      await record(tx, 'ASSET_UPDATE', actor.userId, 'ASSET', assetId, c.get('requestId'))
    })
    return c.json({ assetId, processState: 'PENDING' }, 202)
  })

  app.put('/api/v1/assets/:assetId/cover', protect, smallBody, async c => {
    const actor = await resolveWebActor(c, deps)
    const assetId = z.uuid().parse(c.req.param('assetId'))
    const { sessionId } = SetAssetCoverRequestSchema.parse(await body(c))
    const row = await sessionFor(db, storage, sessionId, actor.userId)
    if (row.mediaType !== 'IMAGE') throw new AuthError('UNSUPPORTED_MEDIA_TYPE', 415)
    if (storage.driver === 'local' && row.status !== 'UPLOADED') throw invalid()

    // Pre-check visibility, edit permission, cover eligibility and version before copying bytes.
    const [existing] = await db.select({ asset: assets, embargo: spaces.embargoUntil }).from(assets)
      .leftJoin(spaces, eq(assets.spaceId, spaces.id)).where(eq(assets.id, assetId))
    if (!existing) throw new AuthError('NOT_FOUND', 404)
    const preDecision = policyService.evaluateAsset(
      { ...actor, projectSpaceIds: await projectSpaces(db, actor.userId) },
      { ...existing.asset, spaceEmbargoUntil: existing.embargo?.toISOString() ?? null },
    )
    if (!preDecision.capabilities.canView) throw new AuthError('NOT_FOUND', 404)
    if (!preDecision.capabilities.canEdit) throw new AuthError('FORBIDDEN', 403)
    const preVersions = await db.select({
      version: assetVersions.version, derivativesManifest: assetVersions.derivativesManifest,
    }).from(assetVersions).where(eq(assetVersions.assetId, assetId))
    if (!isCoverEligible(existing.asset, preVersions)) throw new AuthError('CONFLICT', 409)
    const nextVersion = Math.max(existing.asset.currentVersion, ...preVersions.map(v => v.version)) + 1

    const { sizeBytes, mimeType, sha256, etag, ext } = await inspect(storage, row).catch(tempReadError)
    const key = originalAssetKey(assetId, nextVersion, sha256, ext)
    const requestId = c.get('requestId')
    let committing = false
    let staleKeys: string[] = []
    await storage.copyObject(row.tmpStorageKey, key, etag ? { ifMatch: etag } : undefined).catch(tempReadError)
    try {
      if (storage.driver !== 'local' && !etag) {
        const copy = await storage.getObjectStream(key)
        if (await digest(copy, sizeBytes) !== sha256) throw signatureError()
      }
      const updatedAsset = await db.transaction(async tx => {
        const owner = await lockActiveUser(tx, actor.userId)
        const [locked] = await tx.select({ asset: assets, embargo: spaces.embargoUntil }).from(assets)
          .leftJoin(spaces, eq(assets.spaceId, spaces.id)).where(eq(assets.id, assetId)).for('update', { of: assets })
        if (!locked) throw new AuthError('NOT_FOUND', 404)
        const current = { ...actor, role: owner.role, projectSpaceIds: await projectSpaces(tx, owner.id) }
        const decision = policyService.evaluateAsset(current,
          { ...locked.asset, spaceEmbargoUntil: locked.embargo?.toISOString() ?? null })
        if (!decision.capabilities.canView) throw new AuthError('NOT_FOUND', 404)
        if (!decision.capabilities.canEdit) throw new AuthError('FORBIDDEN', 403)
        const versions = await tx.select().from(assetVersions).where(eq(assetVersions.assetId, assetId)).for('update')
        if (!isCoverEligible(locked.asset, versions)) throw new AuthError('CONFLICT', 409)
        const expectedNext = Math.max(locked.asset.currentVersion, ...versions.map(v => v.version)) + 1
        if (expectedNext !== nextVersion) throw new AuthError('CONFLICT', 409)

        const [claimed] = await tx.update(uploadSessions).set({
          status: 'COMPLETED', completedAt: sql`now()`, actualSizeBytes: sizeBytes,
          detectedMimeType: mimeType, assetId, updatedAt: sql`now()`,
        }).where(and(eq(uploadSessions.id, row.id), eq(uploadSessions.ownerId, owner.id),
          inArray(uploadSessions.status, ['INITIATED', 'UPLOADED']), gt(uploadSessions.expiresAt, sql`now()`)))
          .returning({ id: uploadSessions.id })
        if (!claimed) {
          if (row.expiresAt.getTime() <= Date.now()) throw new AuthError('UPLOAD_SESSION_EXPIRED')
          throw invalid()
        }

        const coverVersions = versions.filter(v => Boolean(readManifest(v.derivativesManifest).coverOnly))
        staleKeys = collectVersionStorageKeys(coverVersions)
        if (coverVersions.length) {
          await tx.delete(assetVersions).where(and(
            eq(assetVersions.assetId, assetId),
            inArray(assetVersions.id, coverVersions.map(v => v.id)),
          ))
        }

        await tx.insert(assetVersions).values({
          assetId, version: nextVersion, storageKey: key, sha256, sizeBytes, mimeType,
          createdBy: owner.id, processState: 'PENDING', derivativesManifest: { coverOnly: true },
        })
        const [asset] = await tx.update(assets).set({
          currentVersion: nextVersion, thumbHash: null, dominantColors: [], width: null, height: null,
          updatedAt: sql`now()`,
        }).where(eq(assets.id, assetId)).returning()
        if (!asset) throw new AuthError('INTERNAL_ERROR', 500)

        await enqueueMediaJob(fromDrizzle(tx, sql), { assetId, version: nextVersion }, boss)
        await tx.insert(domainEvents).values({ type: 'ASSET_CHANGED', resourceId: assetId })
        await record(tx, 'UPLOAD_COMPLETE', owner.id, 'UPLOAD_SESSION', sessionId, requestId)
        await record(tx, 'ASSET_UPDATE', owner.id, 'ASSET', assetId, requestId)

        const notes = await activeAnnotations(tx, [assetId])
        const dto = AssetDtoSchema.strip().parse({
          ...asset, sourceUrl: publicSource(asset.sourceUrl), annotations: notes,
          completeness: computeCompleteness(asset, notes),
          createdAt: asset.createdAt.toISOString(), updatedAt: asset.updatedAt.toISOString(),
        })
        committing = true
        return dto
      })
      await storage.deleteObject(row.tmpStorageKey).catch(() => {})
      for (const oldKey of staleKeys) {
        if (oldKey !== key) await storage.deleteObject(oldKey).catch(() => {})
      }
      return c.json(updatedAsset, 200)
    } catch (error) {
      if (!committing) await storage.deleteObject(key).catch(() => {})
      throw error
    }
  })

  app.delete('/api/v1/assets/:assetId/cover', protect, async c => {
    const actor = await resolveWebActor(c, deps)
    const assetId = z.uuid().parse(c.req.param('assetId'))
    const requestId = c.get('requestId')
    let staleKeys: string[] = []
    const updatedAsset = await db.transaction(async tx => {
      const owner = await lockActiveUser(tx, actor.userId)
      const [locked] = await tx.select({ asset: assets, embargo: spaces.embargoUntil }).from(assets)
        .leftJoin(spaces, eq(assets.spaceId, spaces.id)).where(eq(assets.id, assetId)).for('update', { of: assets })
      if (!locked) throw new AuthError('NOT_FOUND', 404)
      const current = { ...actor, role: owner.role, projectSpaceIds: await projectSpaces(tx, owner.id) }
      const decision = policyService.evaluateAsset(current,
        { ...locked.asset, spaceEmbargoUntil: locked.embargo?.toISOString() ?? null })
      if (!decision.capabilities.canView) throw new AuthError('NOT_FOUND', 404)
      if (!decision.capabilities.canEdit) throw new AuthError('FORBIDDEN', 403)
      const versions = await tx.select().from(assetVersions).where(eq(assetVersions.assetId, assetId)).for('update')
      if (!isCoverEligible(locked.asset, versions)) throw new AuthError('CONFLICT', 409)
      const coverVersions = versions.filter(v => Boolean(readManifest(v.derivativesManifest).coverOnly))
      staleKeys = collectVersionStorageKeys(coverVersions)
      if (coverVersions.length) {
        await tx.delete(assetVersions).where(and(
          eq(assetVersions.assetId, assetId),
          inArray(assetVersions.id, coverVersions.map(v => v.id)),
        ))
      }
      const nextVersion = Math.max(locked.asset.currentVersion, ...versions.map(v => v.version)) + 1
      const [asset] = await tx.update(assets).set({
        currentVersion: nextVersion, thumbHash: null, dominantColors: [], width: null, height: null,
        updatedAt: sql`now()`,
      }).where(eq(assets.id, assetId)).returning()
      if (!asset) throw new AuthError('INTERNAL_ERROR', 500)
      await tx.insert(domainEvents).values({ type: 'ASSET_CHANGED', resourceId: assetId })
      await record(tx, 'ASSET_UPDATE', owner.id, 'ASSET', assetId, requestId)
      const notes = await activeAnnotations(tx, [assetId])
      return AssetDtoSchema.strip().parse({
        ...asset, sourceUrl: publicSource(asset.sourceUrl), annotations: notes,
        completeness: computeCompleteness(asset, notes),
        createdAt: asset.createdAt.toISOString(), updatedAt: asset.updatedAt.toISOString(),
      })
    })
    for (const oldKey of staleKeys) await storage.deleteObject(oldKey).catch(() => {})
    return c.json(updatedAsset, 200)
  })
}
