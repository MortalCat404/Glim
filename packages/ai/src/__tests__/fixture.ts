import { randomUUID } from 'node:crypto'
import {
  annotations, assets, assetVersions, auditLogs, domainEvents, systemSettings, techniques, users, type GlimTx,
} from '@glim/db'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { EligibleAsset } from '../redline.js'

// Only emulate persistence. Run the production policy, key handling, SDK adapter,
// output validators, audit service and orchestration against mutable snapshots.
interface Fixture {
  db: GlimTx
  asset: EligibleAsset
  mode: (value: string) => void
  settings: Map<string, { value: unknown; secret?: string | null | undefined }>
  logs: (typeof auditLogs.$inferInsert)[]
  events: (typeof domainEvents.$inferInsert)[]
  notes: (typeof annotations.$inferInsert)[]
  versions: Partial<typeof assetVersions.$inferSelect>[]
  catalog: { id: string; nameZh: string; nameEn: string }[]
  locks: string[]
  data: {
    asset: EligibleAsset
    embargo: Date | null
    caller: Pick<typeof users.$inferSelect, 'role' | 'status'> | null
    inTransaction: boolean
  }
}

export function taggingFixture(): Fixture {
  const asset: EligibleAsset = {
    id: randomUUID(), ownerId: 'creator', licenseType: 'INTERNAL_ORIGINAL', status: 'ACTIVE',
    currentVersion: 1, mediaType: 'IMAGE', durationMs: null, motionKind: null, spaceType: 'TEAM_PUBLIC', spaceId: null,
  }
  const catalog = Array.from({ length: 3 }, () => ({ id: randomUUID(), nameZh: '光线', nameEn: 'Light' }))
  const settings = new Map<string, { value: unknown; secret?: string | null | undefined }>()
  const mode = (value: string) => settings.set('AI_ENGINE_MODE', { value })
  mode('SELF_HOSTED')
  settings.set('AI_ENGINE_MODEL', { value: 'vision' })
  settings.set('AI_ENGINE_ENDPOINT', { value: 'http://localhost:11434/v1' })
  const logs: (typeof auditLogs.$inferInsert)[] = []
  const events: (typeof domainEvents.$inferInsert)[] = []
  const notes: (typeof annotations.$inferInsert)[] = []
  const versions: Partial<typeof assetVersions.$inferSelect>[] = []
  const data: Fixture['data'] = {
    asset, embargo: null, caller: { role: 'ADMIN', status: 'ACTIVE' }, inTransaction: false,
  }
  const locks: string[] = []
  const db = {
    async transaction(fn: (tx: GlimTx) => unknown) {
      data.inTransaction = true
      try { return await fn(db as unknown as GlimTx) } finally { data.inTransaction = false }
    },
    async execute(query: SQL) {
      const statement = new PgDialect().sqlToQuery(query).sql
      if (statement.includes('pg_advisory_xact_lock')) locks.push(statement)
    },
    selectDistinct(fields: { nameZh: unknown }) { return db.select(fields) },
    select: (fields?: { spaceId?: unknown; code?: unknown; nameZh?: unknown }) => ({
      from(table: unknown) {
        let rows: unknown[]
        if (table === assets && fields?.code) rows = [{ id: asset.id, code: 'A-1' }]
        else if (table === assets) rows = fields?.spaceId ? [{ spaceId: asset.spaceId }] :
          [{ ...data, asset: { ...asset }, mode: settings.get('AI_ENGINE_MODE')?.value }]
        else if (table === systemSettings) rows = Array.from(settings, ([key, row]) => ({ key, ...row }))
        else if (table === users) rows = data.caller ? [data.caller] : []
        else if (table === techniques) rows = catalog.slice()
        else if (table === annotations && fields?.nameZh) rows = catalog
          .filter(t => notes.some(n => n.techniqueId === t.id && !n.rejectedAt))
          .map(t => ({ ...t, assetId: asset.id, aliasesZh: [], aliasesEn: [] }))
        else if (table === annotations) rows = notes.filter(n => !n.rejectedAt)
        else if (table === assetVersions) rows = versions
        else rows = []
        return {
          leftJoin() { return this }, innerJoin() { return this }, where() { return this }, orderBy() { return this },
          for(lock: string) { locks.push(lock); return rows },
          then(resolve: (rows: unknown[]) => unknown) { return resolve(rows) },
        }
      },
    }),
    insert: (table: unknown) => ({
      values(value: unknown) {
        if (table === systemSettings) return {
          onConflictDoUpdate() {
            for (const row of value as (typeof systemSettings.$inferInsert)[]) {
              settings.set(row.key, { value: row.value, secret: row.encryptedSecret })
            }
          },
        }
        if (table === domainEvents) events.push(value as typeof domainEvents.$inferInsert)
        if (table === annotations) notes.push(...value as typeof notes)
        if (table === auditLogs) {
          const row = value as typeof auditLogs.$inferInsert
          logs.push(row)
          return { returning: () => [{ ...row, id: randomUUID(), createdAt: new Date() }] }
        }
      },
    }),
  }
  return { db: db as unknown as GlimTx, asset, mode, settings, logs, events, notes, versions, catalog, locks, data }
}
