import { setTimeout as delay } from 'node:timers/promises'
import { DomainEventSchema } from '@glim/contracts'
import { buildReadableAssetsWhere, policyService } from '@glim/core/policy'
import { assets, domainEvents as events, techniques } from '@glim/db'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { stream } from 'hono/streaming'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { resolveWebActor } from '../auth/middleware.js'
import { discoveryRequest } from './taxonomy.js'

const assetTypes = new Set(['ASSET_CHANGED', 'ASSET_ARCHIVED', 'ANNOTATIONS_CHANGED', 'CITATION_RECORDED'])
const heartbeat = 25_000
const batch = 100

export function registerEventRoutes(app: ApiApp, deps: ApiDeps) {
  const { db } = deps
  app.get('/api/v1/events', c => discoveryRequest(c, deps, async initial => {
    // The frozen schema has no NOTIFY trigger. Poll in bounded batches without
    // holding a dedicated connection. Keep PG microseconds and break ties by UUID.
    const previous = z.uuid().safeParse(c.req.header('Last-Event-ID'))
    const [last] = previous.success ? await db.select({ time: sql<string>`${events.occurredAt}::text`,
      id: events.id }).from(events).where(eq(events.id, previous.data)) : []
    const [start] = await db.select({ time: sql<string>`clock_timestamp()::text` }).from(sql`(values (1)) as origin`)
    let cursor = last ?? { time: start!.time, id: '00000000-0000-0000-0000-000000000000' }
    c.header('Content-Type', 'text/event-stream; charset=utf-8')
    c.header('X-Accel-Buffering', 'no')
    return stream(c, async output => {
      if (deps.shutdownSignal?.aborted) return
      const stop = new AbortController()
      const abort = () => stop.abort()
      output.onAbort(abort)
      c.req.raw.signal.addEventListener('abort', abort, { once: true })
      deps.shutdownSignal?.addEventListener('abort', abort, { once: true })
      try {
        await output.write(': connected\n\n')
        let nextPing = Date.now() + heartbeat
        while (!stop.signal.aborted) {
          const rows = await db.select({ id: events.id, type: events.type, resourceId: events.resourceId,
            occurredAt: events.occurredAt, time: sql<string>`${events.occurredAt}::text` }).from(events)
            .where(sql`(${events.occurredAt}, ${events.id}) > (${cursor.time}::timestamptz, ${cursor.id}::uuid)`)
            .orderBy(events.occurredAt, events.id).limit(batch)
          if (rows.length || Date.now() >= nextPing) {
            const actor = await resolveWebActor(c, deps)
            if (actor.userId !== initial.userId) return
            const ids = rows.flatMap(row => assetTypes.has(row.type) && row.resourceId ? [row.resourceId] : [])
            const readable = new Set(ids.length ? (await db.select({ id: assets.id }).from(assets)
              .where(and(buildReadableAssetsWhere(actor), inArray(assets.id, ids)))).map(row => row.id) : [])
            const techniqueIds = rows.flatMap(row =>
              row.type === 'TAXONOMY_CHANGED' && row.resourceId ? [row.resourceId] : [])
            const changed = techniqueIds.length ? await db.select({
              id: techniques.id, status: techniques.status, proposedBy: techniques.proposedBy,
            }).from(techniques).where(inArray(techniques.id, techniqueIds)) : []
            const curator = policyService.canManageTaxonomy(actor)
            const visibleTechniques = new Set(changed.filter(t =>
              t.status === 'ACTIVE' || curator || t.proposedBy === actor.userId).map(t => t.id))
            const admin = policyService.canManageAdmin(actor)
            for (const { id, time, type, resourceId, occurredAt } of rows) {
              if (stop.signal.aborted) return
              // Suppressed changes advance the poll cursor without writing even an empty frame.
              cursor = { time, id }
              if (assetTypes.has(type) && (!resourceId || !readable.has(resourceId))) continue
              if (type === 'TAXONOMY_CHANGED' && (!resourceId || !visibleTechniques.has(resourceId))) continue
              if (type === 'SETTINGS_CHANGED' && !admin) continue
              if ((type === 'USER_CHANGED' || type === 'GRANT_REVOKED' || type === 'SESSION_REVOKED') &&
                !admin && resourceId !== actor.userId) continue
              const hint = DomainEventSchema.parse({
                id, type, occurredAt: occurredAt.toISOString(),
                resourceId: type === 'TAXONOMY_CHANGED' || assetTypes.has(type) ? resourceId : null,
              })
              await output.write(`id: ${id}\ndata: ${JSON.stringify(hint)}\n\n`)
            }
            if (Date.now() >= nextPing) {
              await output.write(': ping\n\n')
              nextPing = Date.now() + heartbeat
            }
          }
          if (rows.length < batch) await delay(Math.min(1500, nextPing - Date.now()), undefined, { signal: stop.signal })
        }
      } finally {
        c.req.raw.signal.removeEventListener('abort', abort)
        deps.shutdownSignal?.removeEventListener('abort', abort)
      }
    }, async () => { /* End on abort, authorization loss or database failure. Reconnect authenticates again. */ })
  }))
}
