import { DomainSlugSchema, LicenseTypeSchema, MediaTypeSchema } from '@glim/contracts'
import { getDiscoverFeed, searchAssets } from '@glim/core/search'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { discoveryRequest, pageParams } from './taxonomy.js'

const tag = z.string().trim().min(1).max(128).refine(value => !value.includes('\0'))
const filters = z.object({
  ...pageParams, query: z.string().trim().max(256).optional(),
  mediaType: MediaTypeSchema.optional(), licenseType: LicenseTypeSchema.optional(),
  sort: z.enum(['featured', 'citations', 'newest', 'relevance']).optional(),
  domains: z.array(DomainSlugSchema).max(7).optional(),
  techniqueIds: z.array(z.uuid()).max(100).optional(), excludeTechniqueIds: z.array(z.uuid()).max(100).optional(),
  useTags: z.array(tag).max(50).optional(), styleTags: z.array(tag).max(50).optional(),
})

export function registerSearchRoutes(app: ApiApp, deps: ApiDeps) {
  app.get('/api/v1/search', c => discoveryRequest(c, deps, async actor => {
    const list = (key: string) => c.req.queries(key)?.flatMap(value => value.split(','))
    const params = filters.parse({
      ...c.req.query(), query: c.req.query('query') ?? c.req.query('q'),
      domains: list('domains'), techniqueIds: list('techniqueIds'), excludeTechniqueIds: list('excludeTechniqueIds'),
      useTags: list('useTags'), styleTags: list('styleTags'),
    })
    return c.json(await searchAssets(deps.db, actor, params))
  }))
  app.get('/api/v1/discover', c => discoveryRequest(c, deps, async actor =>
    c.json(await getDiscoverFeed(deps.db, actor, MediaTypeSchema.optional().parse(c.req.query('mediaType'))))))
}
