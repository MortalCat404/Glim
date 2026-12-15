import {
  DomainSlugSchema, LocaleSchema, MergeTechniqueRequestSchema, MergeTechniqueTargetRequestSchema,
  ProposeTechniqueRequestSchema, type WebActorContext,
} from '@glim/contracts'
import {
  approveTechnique, getTaxonomySnapshot, getTechniqueDetail, listProposedTechniques, mergeTechnique, proposeTechnique,
  rejectTechnique, searchTechniques, TaxonomyError,
} from '@glim/core/taxonomy'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { AuthError } from '../auth/common.js'
import { resolveWebActor, type ApiEnv } from '../auth/middleware.js'

export async function discoveryRequest(c: Context<ApiEnv>, deps: ApiDeps,
  run: (actor: WebActorContext) => Promise<Response>) {
  c.header('Cache-Control', 'private, no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  if (c.req.header('Sec-Fetch-Site') === 'cross-site' || c.req.raw.headers.has('authorization')) {
    throw new AuthError('FORBIDDEN', 403)
  }
  const actor = await resolveWebActor(c, deps)
  if (c.req.method === 'POST' && c.req.raw.body &&
    c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new AuthError('UNSUPPORTED_MEDIA_TYPE', 415)
  }
  try {
    return await run(actor)
  } catch (error) {
    if (error instanceof TaxonomyError) throw new AuthError(error.code, error.status)
    throw error
  }
}

export const pageParams = {
  cursor: z.string().regex(/^\d{1,9}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
}
const params = z.object({
  ...pageParams, query: z.string().trim().max(256).default(''),
  domain: DomainSlugSchema.optional(), locale: LocaleSchema.optional(),
})

export function registerTaxonomyRoutes(app: ApiApp, deps: ApiDeps) {
  const { db } = deps
  const small = bodyLimit({ maxSize: 64 * 1024, onError: () => { throw new AuthError('FILE_TOO_LARGE', 413) } })
  app.get('/api/v1/taxonomy', c => discoveryRequest(c, deps, async () => c.json(await getTaxonomySnapshot(db))))
  app.get('/api/v1/techniques/search', c => discoveryRequest(c, deps, async () => {
    const input = params.parse({ ...c.req.query(), query: c.req.query('query') ?? c.req.query('q') })
    return c.json(await searchTechniques(db, input))
  }))
  app.get('/api/v1/techniques/proposals', c => discoveryRequest(c, deps, async actor =>
    c.json(await listProposedTechniques(db, actor))))
  app.get('/api/v1/techniques/:id', c => discoveryRequest(c, deps, async actor =>
    c.json(await getTechniqueDetail(db, actor, z.uuid().parse(c.req.param('id'))))))
  app.post('/api/v1/techniques/propose', small, c => discoveryRequest(c, deps, async actor => {
    const body = ProposeTechniqueRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await proposeTechnique(db, actor, body, c.get('requestId')), 201)
  }))
  app.post('/api/v1/techniques/:id/approve', small, c => discoveryRequest(c, deps, async actor =>
    c.json(await approveTechnique(db, actor, z.uuid().parse(c.req.param('id')), c.get('requestId')))))
  app.post('/api/v1/techniques/:id/reject', small, c => discoveryRequest(c, deps, async actor =>
    c.json(await rejectTechnique(db, actor, z.uuid().parse(c.req.param('id')), c.get('requestId')))))
  app.post('/api/v1/techniques/:id/merge', small, c => discoveryRequest(c, deps, async actor => {
    const { targetId } = MergeTechniqueTargetRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await mergeTechnique(db, actor, { sourceId: c.req.param('id'), targetId }, c.get('requestId')))
  }))
  app.post('/api/v1/techniques/merge', small, c => discoveryRequest(c, deps, async actor => {
    const body = MergeTechniqueRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await mergeTechnique(db, actor, body, c.get('requestId')))
  }))
}
