import type { ActorContext } from '@glim/contracts'
import { archiveAsset, getAssetDetailOrTombstone } from '@glim/core/collections'
import { compileReferencePrompt, ReferenceServiceError } from '@glim/core/prompts'
import type { Context, Handler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { AuthError } from '../auth/common.js'
import { resolveWebActor, type ApiEnv } from '../auth/middleware.js'
import { resolveMcpActor } from '../mcp/auth.js'

type Action = (c: Context<ApiEnv>, actor: ActorContext, requestId: string) => Promise<Response>

export function referenceHandler(deps: ApiDeps, action: Action, bearer = false): Handler<ApiEnv> {
  return async c => {
    c.header('Cache-Control', 'private, no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    const origin = c.req.header('Origin')
    if (origin && origin !== deps.config.appOrigin) throw new AuthError('FORBIDDEN', 403)
    if (c.req.header('Sec-Fetch-Site') === 'cross-site' && !['GET', 'HEAD'].includes(c.req.method)) {
      throw new AuthError('FORBIDDEN', 403)
    }
    if (c.req.raw.headers.has('authorization') && !bearer) throw new AuthError('FORBIDDEN', 403)
    const actor = c.req.raw.headers.has('authorization')
      ? await resolveMcpActor(c.req.raw, deps.db, deps.config)
      : await resolveWebActor(c, deps)
    try {
      return await action(c, actor, c.get('requestId'))
    } catch (error) {
      if (!(error instanceof ReferenceServiceError)) throw error
      const code = error.code
      throw new AuthError(code, code === 'NOT_FOUND' ? 404 :
        code === 'CONFLICT' || code === 'IDEMPOTENCY_CONFLICT' ? 409 : code === 'VALIDATION_ERROR' ? 400 : 403)
    }
  }
}

export const limitReferenceBody = bodyLimit({
  maxSize: 64 * 1024,
  onError: () => { throw new AuthError('FILE_TOO_LARGE', 413) },
})

export async function referenceBody(c: Context<ApiEnv>): Promise<unknown> {
  if (c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new AuthError('UNSUPPORTED_MEDIA_TYPE', 415)
  }
  try { return await c.req.json() } catch { throw new AuthError('VALIDATION_ERROR') }
}

export function registerPromptRoutes(app: ApiApp, deps: ApiDeps): void {
  const { db, config: { appOrigin } } = deps
  // Hono captures the entire final segment, including an optional literal .md suffix.
  app.get('/api/v1/assets/:assetId', referenceHandler(deps, async (c, actor) => {
    const segment = c.req.param('assetId') ?? ''
    const markdown = segment.endsWith('.md')
    const id = markdown ? segment.slice(0, -3) : segment
    const result = await getAssetDetailOrTombstone(db, actor, id, { appOrigin })
    if (result.kind === 'not_found') throw new AuthError('NOT_FOUND', 404)
    if (result.kind === 'tombstone') {
      return c.json({
        code: 'ASSET_ARCHIVED', message: 'ASSET_ARCHIVED', requestId: c.get('requestId'),
        details: { tombstone: result.tombstone },
      }, 410)
    }
    if (markdown) return c.body(result.markdownSpec, 200, { 'Content-Type': 'text/markdown; charset=utf-8' })
    return actor.type === 'mcp'
      ? c.json({ asset: result.asset, markdown: result.markdownSpec }) : c.json(result)
  }, true))

  app.post('/api/v1/assets/:assetId/archive', limitReferenceBody, referenceHandler(deps,
    async (c, actor, requestId) => c.json(await archiveAsset(db, actor,
      z.uuid().parse(c.req.param('assetId')), await referenceBody(c), requestId))))

  app.post('/api/v1/prompts/compile', limitReferenceBody, referenceHandler(deps,
    async (c, actor, requestId) => c.json(await compileReferencePrompt(db, actor,
      await referenceBody(c), { appOrigin, requestId })), true))
}
