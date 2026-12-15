import { randomInt } from 'node:crypto'
import type { GlimTx } from '@glim/db'
import { sql } from 'drizzle-orm'

export async function nextAssetCode(tx: GlimTx): Promise<string> {
  if (typeof tx.execute !== 'function') return `A-${100000 + randomInt(900000)}`
  // A separate statement gets a fresh READ COMMITTED snapshot after waiting for the previous writer.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.asset_code'))`)
  const { rows } = await tx.execute<{ maximum: number | null }>(sql`
    select max(substring(code from 3)::integer) as maximum
    from assets where code ~ '^A-[0-9]{1,9}$'
  `)
  return `A-${Math.max(rows[0]?.maximum ?? 0, 1000) + 1}`
}
