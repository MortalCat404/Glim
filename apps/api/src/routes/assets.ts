import {
  AssetDtoSchema, CreateAnnotationRequestSchema, CreateAssetRequestSchema, McpSubmitDraftInputSchema,
  UpdateAssetRequestSchema, type WebActorContext,
} from '@glim/contracts'
import {
  createAsset, findVisibleDuplicates, IngestError, listInbox, mergeContribution, publishDraft, updateAsset,
} from '@glim/core/ingest'
import type { Context, Handler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { AuthError } from '../auth/common.js'
import { resolveWebActor, type ApiEnv } from '../auth/middleware.js'

const capture = CreateAssetRequestSchema.safeExtend({ annotations: McpSubmitDraftInputSchema.shape.annotations })
const contribution = z.strictObject({
  appendWhySaved: z.string().trim().min(1).optional(),
  annotations: CreateAnnotationRequestSchema.array().optional(),
})
const criteria = AssetDtoSchema.pick({ sha256: true, phash: true, sourceUrl: true }).partial()
  .extend({ excludeAssetId: z.uuid().optional() })
  .refine(value => value.sha256 || value.phash || value.sourceUrl)
const page = z.strictObject({
  cursor: z.string().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  includeIncompleteTeam: z.enum(['true', 'false']).transform(value => value === 'true').optional(),
})

type IngestContext = Context<ApiEnv>
type Action = (c: IngestContext, actor: WebActorContext, input: unknown, requestId: string) => Promise<Response>

// Per-route handlers avoid attaching middleware to parallel tracks under /assets.
export function ingestHandler(deps: ApiDeps, action: Action): Handler<ApiEnv> {
  const limit = bodyLimit({ maxSize: 1024 * 1024, onError: () => { throw new AuthError('FILE_TOO_LARGE', 413) } })
  return async c => {
    c.header('Cache-Control', 'private, no-store')
    const origin = c.req.header('Origin')
    const write = !['GET', 'HEAD'].includes(c.req.method)
    if ((write || origin !== undefined) && origin !== deps.config.appOrigin) throw new AuthError('FORBIDDEN', 403)
    if (write && c.req.header('Sec-Fetch-Site') === 'cross-site') throw new AuthError('FORBIDDEN', 403)
    const actor = await resolveWebActor(c, deps)
    let input: unknown = {}
    if (c.req.raw.body) {
      await limit(c, async () => {
        try {
          const raw = await c.req.text()
          if (raw) input = JSON.parse(raw)
        } catch (error) {
          if (error instanceof SyntaxError) throw new AuthError('VALIDATION_ERROR')
          throw error
        }
      })
    }
    try {
      return await action(c, actor, input, c.get('requestId'))
    } catch (error) {
      if (error instanceof IngestError) throw new AuthError(error.code, error.status)
      throw error
    }
  }
}

export function registerAssetIngestRoutes(app: ApiApp, deps: ApiDeps): void {
  const { db } = deps
  const handle = (action: Action) => ingestHandler(deps, action)
  const id = (c: IngestContext) => z.uuid().parse(c.req.param('assetId'))
  app.post('/api/v1/assets', handle(async (c, actor, input, requestId) =>
    c.json(await createAsset(db, actor, capture.parse(input), requestId), 201)))
  app.post('/api/v1/assets/check-duplicates', handle(async (c, actor, input) =>
    c.json({ duplicates: await findVisibleDuplicates(db, actor, criteria.parse(input)) })))
  app.patch('/api/v1/assets/:assetId', handle(async (c, actor, input, requestId) =>
    c.json(await updateAsset(db, actor, id(c), UpdateAssetRequestSchema.parse(input), requestId))))
  app.post('/api/v1/assets/:assetId/publish', handle(async (c, actor, _, requestId) =>
    c.json(await publishDraft(db, actor, id(c), requestId))))
  app.post('/api/v1/assets/:assetId/merge-contribution', handle(async (c, actor, input, requestId) =>
    c.json(await mergeContribution(db, actor, id(c), contribution.parse(input), requestId))))
  app.get('/api/v1/inbox', handle(async (c, actor) =>
    c.json(await listInbox(db, actor, page.parse(c.req.query())))))
}
