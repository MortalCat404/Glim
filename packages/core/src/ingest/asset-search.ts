import { annotations, assets, techniques, type GlimTx } from '@glim/db'
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { extractBasicSearchTokens } from './completeness.js'

async function attachedPhrases(tx: GlimTx, ids: string[]) {
  const rows = await tx.selectDistinct({
    assetId: annotations.assetId, nameZh: techniques.nameZh, nameEn: techniques.nameEn,
    aliasesZh: techniques.aliasesZh, aliasesEn: techniques.aliasesEn,
  }).from(annotations).innerJoin(techniques, eq(techniques.id, annotations.techniqueId))
    .where(and(inArray(annotations.assetId, ids), isNull(annotations.rejectedAt), eq(techniques.status, 'ACTIVE')))
    .orderBy(annotations.assetId, techniques.nameZh, techniques.nameEn)
  const phrases = new Map<string, string[]>()
  for (const row of rows) {
    const items = phrases.get(row.assetId) ?? []
    items.push(row.nameZh, row.nameEn, ...row.aliasesZh, ...row.aliasesEn)
    phrases.set(row.assetId, items)
  }
  return phrases
}

export async function assetSearchFields(tx: GlimTx, input: Parameters<typeof extractBasicSearchTokens>[0],
  annotatedId?: string) {
  const phrases = annotatedId ? (await attachedPhrases(tx, [annotatedId])).get(annotatedId) : undefined
  const searchTokens = extractBasicSearchTokens(input, phrases)
  return { searchTokens, searchVector: sql`to_tsvector('simple', ${searchTokens})` }
}

type SearchTarget = Pick<typeof assets.$inferSelect, 'id' | 'code' | 'title' | 'whySaved' | 'useTags' | 'styleTags' | 'sourceDomain'>

export function lockSearchTargets(tx: GlimTx, where: SQL): Promise<SearchTarget[]> {
  return tx.select({
    id: assets.id, code: assets.code, title: assets.title, whySaved: assets.whySaved,
    useTags: assets.useTags, styleTags: assets.styleTags, sourceDomain: assets.sourceDomain,
  }).from(assets).where(where).orderBy(assets.id).for('update', { noWait: true })
}

export async function refreshAssetSearch(tx: GlimTx, id: string) {
  await refreshLockedAssetSearch(tx, await lockSearchTargets(tx, eq(assets.id, id)))
}

// Taxonomy changes supply locked rows from before the merge. Read the
// current annotations and batch index writes for popular techniques.
export async function refreshLockedAssetSearch(tx: GlimTx, rows: SearchTarget[]) {
  for (let start = 0; start < rows.length; start += 250) {
    const batch = rows.slice(start, start + 250)
    const phrases = await attachedPhrases(tx, batch.map(row => row.id))
    const values = batch.map(row => sql`(${row.id}::uuid, ${extractBasicSearchTokens(row, phrases.get(row.id))}::text)`)
    await tx.execute(sql`update assets set search_tokens = v.tokens, search_vector = to_tsvector('simple', v.tokens)
      from (values ${sql.join(values, sql`, `)}) as v(id, tokens) where assets.id = v.id`)
  }
}
