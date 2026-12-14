import { ConfirmAnnotationRequestSchema, CreateAnnotationRequestSchema, UpdateAnnotationRequestSchema } from '@glim/contracts'
import {
  confirmAnnotation, createAnnotation, deleteAnnotation, listAnnotations, rejectAnnotation, updateAnnotation,
} from '@glim/core/ingest'
import type { Context } from 'hono'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { ingestHandler } from './assets.js'

const base = '/api/v1/assets/:assetId/annotations'
const item = base + '/:annotationId'
const assetId = (c: Context) => z.uuid().parse(c.req.param('assetId'))
const annotationId = (c: Context) => z.uuid().parse(c.req.param('annotationId'))

export function registerAnnotationRoutes(app: ApiApp, deps: ApiDeps): void {
  const { db } = deps
  app.get(base, ingestHandler(deps, async (c, actor) =>
    c.json({ annotations: await listAnnotations(db, actor, assetId(c)) })))
  app.post(base, ingestHandler(deps, async (c, actor, body, requestId) =>
    c.json(await createAnnotation(db, actor, assetId(c), CreateAnnotationRequestSchema.parse(body), requestId), 201)))
  app.patch(item, ingestHandler(deps, async (c, actor, body, requestId) =>
    c.json(await updateAnnotation(db, actor, assetId(c), annotationId(c), UpdateAnnotationRequestSchema.parse(body), requestId))))
  app.post(item + '/confirm', ingestHandler(deps, async (c, actor, body, requestId) =>
    c.json(await confirmAnnotation(db, actor, assetId(c), annotationId(c), ConfirmAnnotationRequestSchema.parse(body), requestId))))
  app.post(item + '/reject', ingestHandler(deps, async (c, actor, _, requestId) => {
    await rejectAnnotation(db, actor, assetId(c), annotationId(c), requestId)
    return c.body(null, 204)
  }))
  app.delete(item, ingestHandler(deps, async (c, actor, _, requestId) => {
    await deleteAnnotation(db, actor, assetId(c), annotationId(c), requestId)
    return c.body(null, 204)
  }))
}
