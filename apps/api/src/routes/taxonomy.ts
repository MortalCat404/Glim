import {
  CheckSimilarTechniquesRequestSchema, CreateTechniqueRequestSchema, DomainSlugSchema, LocaleSchema,
  MergeTechniqueRequestSchema, MergeTechniqueTargetRequestSchema, ProposeTechniqueRequestSchema,
  RejectTechniqueRequestSchema, SetTechniqueDemoRequestSchema, UpdateTechniqueRequestSchema,
  type WebActorContext,
} from '@glim/contracts'
import {
  approveTechnique, checkSimilarTechniques, createTechnique, deprecateTechnique, getCurationWorkspace,
  getMergeImpact, getTaxonomySnapshot, getTechniqueDetail, listMyProposals, listProposedTechniques,
  mergeTechnique, proposeTechnique, rejectTechnique, reopenTechnique, restoreTechnique, searchTechniques,
  setTechniqueDemo, TaxonomyError, updateTechnique,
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
  if (['POST', 'PATCH', 'PUT'].includes(c.req.method) && c.req.raw.body &&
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
  app.get('/api/v1/techniques/curation', c => discoveryRequest(c, deps, async actor =>
    c.json(await getCurationWorkspace(db, actor))))
  app.get('/api/v1/techniques/my-proposals', c => discoveryRequest(c, deps, async actor =>
    c.json(await listMyProposals(db, actor))))
  app.post('/api/v1/techniques/check-similar', small, c => discoveryRequest(c, deps, async () => {
    const body = CheckSimilarTechniquesRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await checkSimilarTechniques(db, body))
  }))
  app.post('/api/v1/techniques', small, c => discoveryRequest(c, deps, async actor => {
    const body = CreateTechniqueRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await createTechnique(db, actor, body, c.get('requestId')), 201)
  }))
  app.post('/api/v1/techniques/propose', small, c => discoveryRequest(c, deps, async actor => {
    const body = ProposeTechniqueRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await proposeTechnique(db, actor, body, c.get('requestId')), 201)
  }))
  app.post('/api/v1/techniques/merge', small, c => discoveryRequest(c, deps, async actor => {
    const body = MergeTechniqueRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await mergeTechnique(db, actor, body, c.get('requestId')))
  }))

  app.get('/api/v1/techniques/:id', c => discoveryRequest(c, deps, async actor =>
    c.json(await getTechniqueDetail(db, actor, z.uuid().parse(c.req.param('id'))))))
  app.patch('/api/v1/techniques/:id', small, c => discoveryRequest(c, deps, async actor => {
    const body = UpdateTechniqueRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await updateTechnique(db, actor, z.uuid().parse(c.req.param('id')), body, c.get('requestId')))
  }))
  app.post('/api/v1/techniques/:id/demo', small, c => discoveryRequest(c, deps, async actor => {
    const body = SetTechniqueDemoRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await setTechniqueDemo(db, actor, z.uuid().parse(c.req.param('id')), body, c.get('requestId')))
  }))
  app.get('/api/v1/techniques/:id/merge-impact', c => discoveryRequest(c, deps, async actor => {
    const sourceId = z.uuid().parse(c.req.param('id'))
    const targetId = z.uuid().parse(c.req.query('targetId'))
    return c.json(await getMergeImpact(db, actor, sourceId, targetId))
  }))
  app.post('/api/v1/techniques/:id/approve', small, c => discoveryRequest(c, deps, async actor =>
    c.json(await approveTechnique(db, actor, z.uuid().parse(c.req.param('id')), c.get('requestId')))))
  app.post('/api/v1/techniques/:id/reject', small, c => discoveryRequest(c, deps, async actor => {
    const raw = await c.req.json().catch(() => ({}))
    const body = RejectTechniqueRequestSchema.parse(raw && typeof raw === 'object' ? raw : {})
    return c.json(await rejectTechnique(db, actor, z.uuid().parse(c.req.param('id')), c.get('requestId'), body.reason))
  }))
  app.post('/api/v1/techniques/:id/reopen', small, c => discoveryRequest(c, deps, async actor =>
    c.json(await reopenTechnique(db, actor, z.uuid().parse(c.req.param('id')), c.get('requestId')))))
  app.post('/api/v1/techniques/:id/deprecate', small, c => discoveryRequest(c, deps, async actor =>
    c.json(await deprecateTechnique(db, actor, z.uuid().parse(c.req.param('id')), c.get('requestId')))))
  app.post('/api/v1/techniques/:id/restore', small, c => discoveryRequest(c, deps, async actor =>
    c.json(await restoreTechnique(db, actor, z.uuid().parse(c.req.param('id')), c.get('requestId')))))
  app.post('/api/v1/techniques/:id/merge', small, c => discoveryRequest(c, deps, async actor => {
    const body = MergeTechniqueTargetRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await mergeTechnique(db, actor, { ...body, sourceId: c.req.param('id') }, c.get('requestId')))
  }))
}
