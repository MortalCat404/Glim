import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema/index.js'

export type GlimDb = NodePgDatabase<typeof schema>
export type GlimTx = Parameters<Parameters<GlimDb['transaction']>[0]>[0]
export type GlimDbOrTx = GlimDb | GlimTx

export function createPool(databaseUrl = process.env.DATABASE_URL): Pool {
  if (!databaseUrl?.trim()) throw new Error('DATABASE_URL is required')
  return new Pool({ connectionString: databaseUrl })
}

// Keep the pool accessible for shutdown even when the caller supplied a URL.
export function createDb(poolOrUrl: Pool | string = createPool()): GlimDb & { $client: Pool } {
  const pool = typeof poolOrUrl === 'string' ? createPool(poolOrUrl) : poolOrUrl
  return drizzle(pool, { schema })
}

export function withTransaction<T>(db: GlimDbOrTx, fn: (tx: GlimTx) => Promise<T>): Promise<T> {
  return db.transaction(fn)
}
