import { Readable } from 'node:stream'
import { MediaVariantSchema, type ActorContext, type ErrorCode } from '@glim/contracts'
import { auditService } from '@glim/core/audit'
import { policyService } from '@glim/core/policy'
import { assets, assetVersions, spaces } from '@glim/db'
import { derivativeKey, mediaExtensions, originalAssetKey, readManifest } from '@glim/storage'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { AuthError } from '../auth/common.js'
import { resolveWebActor } from '../auth/middleware.js'
import { resolveMcpActor } from '../mcp/auth.js'
import type { MediaServices } from './index.js'

export function parseRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim())
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end && start < size ? { start, end } : null
}

export function registerMedia(app: ApiApp, deps: ApiDeps, { storage, accelMode }: MediaServices) {
  const { db, config } = deps
  // Hono dispatches HEAD to the GET handler, preserving the original request method.
  app.get('/media/:assetId/:variant/:version', async c => {
    c.header('Cache-Control', 'private, no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Vary', 'Cookie, Authorization')
    const bearer = c.req.raw.headers.has('authorization')
    const id = z.uuid().safeParse(c.req.param('assetId')).data
    let actor: ActorContext | undefined
    async function audit(errorCode?: ErrorCode) {
      await db.transaction(tx => auditService.record(tx, {
        requestId: c.get('requestId'), action: 'MEDIA_READ', outcome: errorCode ? 'DENIED' : 'SUCCESS',
        actorType: bearer ? 'mcp' : 'web', actorUserId: actor?.userId ?? null,
        grantId: actor?.type === 'mcp' ? actor.grantId : null, resourceType: 'ASSET',
        ...(id && { resourceId: id }), ...(errorCode && { errorCode }),
      }))
    }
    const deny = async (error: AuthError): Promise<never> => {
      await audit(error.code)
      throw error
    }
    try {
      actor = bearer ? await resolveMcpActor(c.req.raw, db, config) : await resolveWebActor(c, deps)
    } catch (e) {
      if (e instanceof AuthError) return deny(e)
      throw e
    }
    const variant = MediaVariantSchema.safeParse(c.req.param('variant')).data
    const version = Number(c.req.param('version'))
    const missing = () => deny(new AuthError('NOT_FOUND', 404))
    if (!id || !variant || !Number.isInteger(version) || version < 1 || version > 2147483647) return missing()
    const [row] = await db.select({
      asset: { id: assets.id, ownerId: assets.ownerId, status: assets.status, licenseType: assets.licenseType,
        spaceType: assets.spaceType, spaceId: assets.spaceId },
      revision: { storageKey: assetVersions.storageKey, mimeType: assetVersions.mimeType,
        sizeBytes: assetVersions.sizeBytes, sha256: assetVersions.sha256, derivativesManifest: assetVersions.derivativesManifest },
      embargo: spaces.embargoUntil,
    })
      .from(assets).leftJoin(spaces, eq(spaces.id, assets.spaceId))
      .innerJoin(assetVersions, and(eq(assets.id, assetVersions.assetId), eq(assetVersions.version, version)))
      .where(eq(assets.id, id))
    if (!row) return missing()
    const now = new Date()
    const target = { ...row.asset, spaceEmbargoUntil: row.embargo?.toISOString() ?? null }
    const decision = policyService.evaluateAsset(actor, target, now)
    if (!decision.capabilities.canReadMedia) {
      const reason = decision.denyReasons.find(r => r.capability === 'canReadMedia')?.code
      if (reason === 'CONFIDENTIAL_BLOCKED' && decision.effectiveSpaceType === 'TEAM_PUBLIC') {
        return deny(new AuthError(reason, 403))
      }
      if (decision.canViewTombstone) return deny(new AuthError('ASSET_ARCHIVED', 404))
      return missing()
    }
    const { revision } = row
    const original = variant === 'original'
    const object = original ? revision : readManifest(revision.derivativesManifest)[variant]
    if (!object || !object.sha256 || !/^[a-f0-9]{64}$/.test(object.sha256) ||
      !Number.isSafeInteger(object.sizeBytes) || object.sizeBytes <= 0) return missing()
    if (!original && object.storageKey !== derivativeKey(row.asset.id, version, variant)) return missing()
    if (original) {
      const ext = mediaExtensions.get(revision.mimeType)?.[0]
      if (!ext || object.storageKey !== originalAssetKey(row.asset.id, version, object.sha256, ext)) return missing()
    }
    const mime = original ? revision.mimeType : variant === 'clip_preview' ? 'video/mp4' : 'image/webp'
    const cacheControl = policyService.getMediaCacheControl(target, variant, now)
    const cacheable = cacheControl === 'private, no-cache'
    const etag = `"${object.sha256}"`
    const match = c.req.header('If-None-Match')?.split(',').some(s =>
      s.trim() === '*' || s.trim().replace(/^W\//, '') === etag)
    await audit()
    c.header('Cache-Control', cacheControl)
    if (cacheable) {
      c.header('ETag', etag)
      if (match) return c.body(null, 304)
    } else {
      c.header('X-Accel-Buffering', 'no')
    }
    if (original) c.header('Content-Disposition', 'attachment')
    c.header('Accept-Ranges', 'bytes')
    c.header('Content-Type', mime)
    const { storageKey, sizeBytes } = object
    const rangeHeader = c.req.header('Range')
    const range = rangeHeader ? parseRange(rangeHeader, sizeBytes) : undefined
    if (range === null) {
      c.header('Content-Range', `bytes */${sizeBytes}`)
      return c.body(null, 416)
    }
    // nginx's static not-modified filter treats '*' as a match even with etag off.
    const staticWildcard = storage.driver === 'local' && !cacheable && c.req.header('If-None-Match')?.trim() === '*'
    if (!staticWildcard && (accelMode === 'nginx' || (config.trustProxy && c.req.header('X-Glim-Proxy') === 'nginx'))) {
      const redirect = await storage.resolveAccelRedirect(storageKey, cacheable)
      if (redirect) {
        c.header('X-Accel-Redirect', redirect.headerPath)
        return c.body(null, 200)
      }
    }
    const length = range ? range.end - range.start + 1 : sizeBytes
    const status = range ? 206 : 200
    if (range) c.header('Content-Range', `bytes ${range.start}-${range.end}/${sizeBytes}`)
    if (c.req.method === 'HEAD') return c.body(null, status, { 'Content-Length': String(length) })
    const result = await storage.getObjectStream(storageKey, range)
    if (result.sizeBytes !== sizeBytes || result.contentLength !== length) {
      result.stream.destroy()
      throw new AuthError('INTERNAL_ERROR', 500)
    }
    return c.body(Readable.toWeb(result.stream) as ReadableStream<Uint8Array>, status, { 'Content-Length': String(length) })
  })
}
