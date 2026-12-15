import {
  addCollectionItem, createCollection, deleteCollection, getCollectionDetail, getMyContributions, listAssetCitations,
  listCollections, recordCitation, removeCollectionItem, resolveSharePick, toggleFavorite, updateCollection,
} from '@glim/core/collections'
import type { Context } from 'hono'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { AuthError } from '../auth/common.js'
import type { ApiEnv } from '../auth/middleware.js'
import { limitReferenceBody, referenceBody, referenceHandler } from './prompts.js'

function id(c: Context<ApiEnv>, param = 'id') {
  return z.uuid().parse(c.req.param(param))
}

export function registerCollectionRoutes(app: ApiApp, deps: ApiDeps): void {
  const { db } = deps
  const path = '/api/v1/collections'
  const handle = (action: Parameters<typeof referenceHandler>[1]) => referenceHandler(deps, action)
  app.get('/api/v1/me/contributions', handle(async (c, actor) => {
    if ((c.req.queries('sort')?.length ?? 0) > 1) throw new AuthError('VALIDATION_ERROR')
    const sort = z.enum(['citations', 'newest']).default('citations').parse(c.req.query('sort'))
    return c.json(await getMyContributions(db, actor, { sort }))
  }))
  app.get('/api/v1/picks/resolve', handle(async (c, actor) => {
    if (c.req.queries('pick')?.length !== 1) throw new AuthError('VALIDATION_ERROR')
    return c.json(await resolveSharePick(db, actor, c.req.query()))
  }))
  app.get(path, handle(async (c, actor) => {
    const assetId = z.uuid().optional().parse(c.req.query('assetId'))
    return c.json(await listCollections(db, actor, assetId))
  }))
  app.post(path, limitReferenceBody, handle(async (c, actor, requestId) =>
    c.json(await createCollection(db, actor, await referenceBody(c), requestId), 201)))
  app.get(path + '/:id', handle(async (c, actor) => c.json(await getCollectionDetail(db, actor, id(c)))))
  app.patch(path + '/:id', limitReferenceBody, handle(async (c, actor, requestId) =>
    c.json(await updateCollection(db, actor, id(c), await referenceBody(c), requestId))))
  app.delete(path + '/:id', handle(async (c, actor, requestId) => {
    await deleteCollection(db, actor, id(c), requestId)
    return c.body(null, 204)
  }))
  app.post(path + '/:id/items', limitReferenceBody, handle(async (c, actor, requestId) =>
    c.json(await addCollectionItem(db, actor, id(c), await referenceBody(c), requestId), 201)))
  app.delete(path + '/:id/items/:assetId', handle(async (c, actor, requestId) => {
    await removeCollectionItem(db, actor, id(c), id(c, 'assetId'), requestId)
    return c.body(null, 204)
  }))
  app.post('/api/v1/favorites/:assetId/toggle', limitReferenceBody, handle(async (c, actor, requestId) =>
    c.json(await toggleFavorite(db, actor, id(c, 'assetId'), requestId))))
  app.post('/api/v1/citations', limitReferenceBody, referenceHandler(deps, async (c, actor, requestId) =>
    c.json(await recordCitation(db, actor, await referenceBody(c), requestId)), true))
  app.get('/api/v1/assets/:assetId/citations', handle(async (c, actor) =>
    c.json(await listAssetCitations(db, actor, id(c, 'assetId')))))
}
