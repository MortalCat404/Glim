import type { ActorContext, DomainSlug, GalleryCardDto, McpSearchAssetsInput, MediaType } from '@glim/contracts'
import { annotations, assets, domains, techniques, type GlimDbOrTx } from '@glim/db'
import {
  and, arrayOverlaps, count, countDistinct, desc, eq, exists, inArray, isNull, ne, not, or, sql, type SQL,
} from 'drizzle-orm'
import {
  catalogWhere, galleryFields, pageBounds, publicTechnique, searchTechniques, searchTerm,
} from '../taxonomy/taxonomy-service.js'

export type SearchAssetsParams = McpSearchAssetsInput & {
  sort?: 'featured' | 'citations' | 'newest' | 'relevance' | undefined
  includeTotal?: boolean
}

export interface SearchFacets {
  totalAssets: number
  matchedAssets: number
  domains: Partial<Record<DomainSlug, number>>
  origins: { all: number; TEAM: number; SEED: number }
}

export const galleryCardFields = {
  ...galleryFields,
  // Qualify the outer id explicitly in the correlated projection (Drizzle strips
  // column qualifiers from single-table SELECT fields).
  techniqueIds: sql<string[]>`array(select distinct a.technique_id from annotations a
    join techniques t on t.id = a.technique_id where a.asset_id = assets.id and a.rejected_at is null
    and a.state = 'CONFIRMED' and t.status = 'ACTIVE' order by a.technique_id)`,
}

// Only the Web galleries use this projection. Hash the selected code in PG
// so that even a page of large snippets never crosses the DB connection.
const compactCardFields = {
  ...galleryCardFields,
  sha256: assets.sha256,
  motionCode: sql<null>`null::text`,
  motionCodeHash: sql<string | null>`case when ${assets.motionKind} = 'CODE'
    then encode(sha256(convert_to(${assets.motionCode}, 'UTF8')), 'hex') end`,
} satisfies Record<keyof GalleryCardDto, unknown>

const newest = [desc(assets.createdAt), assets.id]
const featured = [desc(assets.isFeatured), sql`${assets.featuredRank} asc nulls last`]
const escapeLike = (term: string) => term.replace(/[\\%_]/g, '\\$&')

function annotated(db: GlimDbOrTx, condition?: SQL, joinDomains = false) {
  const base = db.select({ id: annotations.id }).from(annotations)
    .innerJoin(techniques, eq(annotations.techniqueId, techniques.id))
  const query = joinDomains ? base.innerJoin(domains, eq(techniques.domainId, domains.id)) : base
  return exists(query.where(and(eq(annotations.assetId, assets.id), isNull(annotations.rejectedAt),
    eq(techniques.status, 'ACTIVE'), condition)))
}

async function buildSearchContext(db: GlimDbOrTx, actor: ActorContext, params: SearchAssetsParams = {}) {
  const readable = catalogWhere(actor, new Date())
  const { term: normalized, ts: parsed } = searchTerm(params.query ?? '')
  // Require both code tokens. An OR on the common "a" prefix would now
  // match every indexed asset, and a substring match would mix A-1 with A-10.
  const term = normalized.replace(/^#(?=a-\d+$)/, '')
  const isCode = /^a-\d+$/.test(term)
  const ts = isCode ? sql`plainto_tsquery('simple', ${term.replace('-', ' ')})` : parsed
  const allMatchedTechniques = term && !isCode ? (await searchTechniques(db, { query: term, limit: 100 })).items : []
  const matchedTechniques = allMatchedTechniques.slice(0, 12)
  const matchedTechniqueIds = allMatchedTechniques.map(t => t.id)
  const hasTrigrams = term.replace(/\s+/g, '').length >= 3
  const likePattern = hasTrigrams && !isCode ? `%${escapeLike(term)}%` : null
  const unindexedBody = sql`lower(concat_ws(' ', u.code, u.title, u.why_saved, u.source_domain,
    array_to_string(u.use_tags, ' '), array_to_string(u.style_tags, ' ')))`
  // Keep each branch indexable on the outer assets table (BitmapOr). The two
  // uncorrelated arrays are evaluated once, including the fallback for unindexed rows.
  const match = term ? or(
    ts ? sql`${assets.searchVector} @@ ${ts}` : undefined,
    likePattern ? sql`${assets.searchTokens} like ${likePattern} escape '\\'` : undefined,
    isCode ? eq(assets.code, term.toUpperCase()) : undefined,
    matchedTechniqueIds.length ? sql`${assets.id} = any(array(select a.asset_id from annotations a
      where a.rejected_at is null and a.technique_id = any(array[${sql.join(
        matchedTechniqueIds.map(id => sql`${id}::uuid`), sql`, `,
      )}])))` : undefined,
    sql`${assets.id} = any(array(select u.id from assets u
      where u.search_vector is null and strpos(${unindexedBody}, ${term}) > 0))`,
  ) : undefined
  const whereFor = (omit?: 'domains' | 'origin') => and(
    readable, match,
    params.mediaType && eq(assets.mediaType, params.mediaType),
    omit !== 'origin' && params.origin ? eq(assets.origin, params.origin) : undefined,
    params.licenseType && eq(assets.licenseType, params.licenseType),
    omit !== 'domains' && params.domains?.length ? annotated(db, inArray(domains.slug, params.domains), true) : undefined,
    omit !== 'domains' && params.techniqueIds?.length ? annotated(db, inArray(annotations.techniqueId, params.techniqueIds)) : undefined,
    params.excludeTechniqueIds?.length
      ? not(annotated(db, inArray(annotations.techniqueId, params.excludeTechniqueIds))) : undefined,
    params.useTags?.length ? arrayOverlaps(assets.useTags, params.useTags) : undefined,
    params.styleTags?.length ? arrayOverlaps(assets.styleTags, params.styleTags) : undefined,
  )
  return { readable, term, ts, matchedTechniques, allMatchedTechniques, whereFor }
}

export async function searchAssets(db: GlimDbOrTx, actor: ActorContext, params: SearchAssetsParams = {}) {
  const { term, ts, matchedTechniques, allMatchedTechniques, whereFor } = await buildSearchContext(db, actor, params)
  const { offset, limit } = pageBounds(params)
  const filters = whereFor()
  const rank = ts ? sql`case when ${assets.searchVector} @@ ${ts}
    then coalesce(ts_rank_cd(${assets.searchVector}, ${ts}), 0) else 0::real end` : sql`0::real`
  const quality = [desc(annotated(db, eq(annotations.state, 'CONFIRMED'))),
    desc(assets.completeness), desc(assets.citationCount)]
  const relevance = params.sort === 'relevance' && term
  const exactIds = relevance ? allMatchedTechniques.filter(t =>
    [t.nameZh, t.nameEn, ...t.aliasesZh, ...t.aliasesEn].some(s => s.normalize('NFKC').trim().toLowerCase() === term),
  ).map(t => t.id) : []
  const exact = sql`case when ${assets.code} = ${term.toUpperCase()} then 3
    when lower(btrim(${assets.title})) = ${term} then 2
    when ${exactIds.length ? annotated(db, inArray(annotations.techniqueId, exactIds)) : sql`false`} then 1 else 0 end`
  const order = params.sort === 'newest' ? newest : params.sort === 'citations'
    ? [desc(assets.citationCount), ...newest]
    : relevance ? [desc(exact), desc(rank), ...quality, ...newest]
    : [...(params.sort === 'featured' ? featured : []), ...quality, desc(rank), ...newest]
  const fields = actor.type === 'web' ? compactCardFields : galleryCardFields
  const [rows, totals] = await Promise.all([
    db.select(fields).from(assets).where(filters).orderBy(...order).offset(offset).limit(limit + 1),
    params.includeTotal === false ? null : db.select({ value: count() }).from(assets).where(filters),
  ])
  return {
    matchedTechniques, items: rows.slice(0, limit),
    totalCount: totals === null ? null : totals[0]?.value ?? 0,
    nextCursor: rows.length > limit ? String(offset + limit) : null,
  }
}

export async function getSearchFacets(db: GlimDbOrTx, actor: ActorContext,
  params: SearchAssetsParams = {}): Promise<SearchFacets> {
  const { readable, whereFor } = await buildSearchContext(db, actor, params)
  const [totals, matched, domainRows, originRows] = await Promise.all([
    db.select({ value: count() }).from(assets).where(readable),
    db.select({ value: count() }).from(assets).where(whereFor()),
    db.select({ slug: domains.slug, value: countDistinct(assets.id) })
      .from(assets)
      .innerJoin(annotations, eq(annotations.assetId, assets.id))
      .innerJoin(techniques, eq(annotations.techniqueId, techniques.id))
      .innerJoin(domains, eq(techniques.domainId, domains.id))
      .where(and(whereFor('domains'), isNull(annotations.rejectedAt), eq(techniques.status, 'ACTIVE')))
      .groupBy(domains.slug),
    db.select({ origin: assets.origin, value: count() })
      .from(assets)
      .where(whereFor('origin'))
      .groupBy(assets.origin),
  ])
  const domainCounts: Partial<Record<DomainSlug, number>> = {}
  for (const row of domainRows) domainCounts[row.slug] = row.value
  const origins = { all: 0, TEAM: 0, SEED: 0 }
  for (const row of originRows) {
    origins[row.origin] = row.value
    origins.all += row.value
  }
  return {
    totalAssets: totals[0]?.value ?? 0,
    matchedAssets: matched[0]?.value ?? 0,
    domains: domainCounts,
    origins,
  }
}

export async function getSearchSuggestions(db: GlimDbOrTx, actor: ActorContext,
  input: string | SearchAssetsParams = {}) {
  const params = typeof input === 'string' ? { query: input } : input
  const { matchedTechniques, items } = await searchAssets(db, actor, { ...params, limit: params.limit ?? 6, includeTotal: false })
  return { matchedTechniques, items: items.map(({ id, code, title, mediaType }) => ({ id, code, title, mediaType })) }
}

export async function getDiscoverFeed(db: GlimDbOrTx, actor: ActorContext, mediaType?: MediaType) {
  const readable = catalogWhere(actor, new Date())
  const order = [...featured, desc(assets.completeness), desc(assets.citationCount), ...newest]
  // Interleave equal ranks across types. Sparse groups drop out naturally, without extra gallery queries.
  const curatedOrder = mediaType ? order : [
    sql`row_number() over (partition by ${assets.mediaType} order by ${sql.join(order, sql`, `)})`,
    sql`case ${assets.mediaType} when 'VIDEO' then 1 when 'IMAGE' then 2 else 3 end`,
  ]
  const fields = actor.type === 'web' ? compactCardFields : galleryCardFields
  const [hero] = await db.select(fields).from(assets).where(readable).orderBy(...order).limit(1)
  const heroAsset = hero ?? null
  const frequency = countDistinct(assets.id)
  const [curatedAssets, frequent, recentActivity] = await Promise.all([
    db.select(fields).from(assets).where(and(readable, hero && ne(assets.id, hero.id),
      mediaType && eq(assets.mediaType, mediaType))).orderBy(...curatedOrder).limit(8),
    db.select({ technique: techniques, frequency }).from(assets)
      .innerJoin(annotations, eq(annotations.assetId, assets.id))
      .innerJoin(techniques, eq(annotations.techniqueId, techniques.id))
      .where(and(readable, eq(techniques.status, 'ACTIVE'), eq(annotations.state, 'CONFIRMED'),
        isNull(annotations.rejectedAt)))
      .groupBy(techniques.id).orderBy(desc(frequency), techniques.id).limit(12),
    db.select({ id: assets.id, code: assets.code, title: assets.title, mediaType: assets.mediaType,
      updatedAt: assets.updatedAt }).from(assets).where(and(readable, eq(assets.spaceType, 'TEAM_PUBLIC')))
      .orderBy(desc(assets.updatedAt), assets.id).limit(6),
  ])
  return { heroAsset, curatedAssets, recentActivity, coldStart: !heroAsset,
    highFrequencyTechniques: frequent.map(row => ({ ...publicTechnique(row.technique), frequency: row.frequency })) }
}
