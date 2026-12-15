import type { ActorContext, McpSearchAssetsInput, MediaType } from '@glim/contracts'
import { annotations, assets, domains, techniques, type GlimDbOrTx } from '@glim/db'
import {
  and, arrayOverlaps, count, countDistinct, desc, eq, exists, inArray, isNull, ne, not, or, sql, type SQL,
} from 'drizzle-orm'
import {
  catalogWhere, galleryFields, pageBounds, publicTechnique, searchTechniques, searchTerm,
} from '../taxonomy/taxonomy-service.js'

export type SearchAssetsParams = McpSearchAssetsInput & {
  sort?: 'featured' | 'citations' | 'newest' | 'relevance' | undefined
}

export const galleryCardFields = {
  ...galleryFields,
  // Qualify the outer id explicitly in the correlated projection (Drizzle strips
  // column qualifiers from single-table SELECT fields).
  techniqueIds: sql<string[]>`array(select distinct a.technique_id from annotations a
    join techniques t on t.id = a.technique_id where a.asset_id = assets.id and a.rejected_at is null
    and a.state = 'CONFIRMED' and t.status = 'ACTIVE' order by a.technique_id)`,
}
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

export async function searchAssets(db: GlimDbOrTx, actor: ActorContext, params: SearchAssetsParams = {}) {
  const readable = catalogWhere(actor, new Date())
  const { offset, limit } = pageBounds(params)
  const { term, ts } = searchTerm(params.query ?? '')
  const allMatchedTechniques = term ? (await searchTechniques(db, { query: term, limit: 100 })).items : []
  const matchedTechniques = allMatchedTechniques.slice(0, 12)
  const matchedTechniqueIds = allMatchedTechniques.map(t => t.id)
  const hasTrigrams = term.replace(/\s+/g, '').length >= 3
  const likePattern = hasTrigrams ? `%${escapeLike(term)}%` : null
  const unindexedBody = sql`lower(concat_ws(' ', u.code, u.title, u.why_saved, u.source_domain,
    array_to_string(u.use_tags, ' '), array_to_string(u.style_tags, ' ')))`
  // Keep each branch indexable on the outer assets table (BitmapOr). The two
  // uncorrelated arrays are evaluated once, including the fallback for unindexed rows.
  const match = term ? or(
    ts ? sql`${assets.searchVector} @@ ${ts}` : undefined,
    likePattern ? sql`${assets.searchTokens} like ${likePattern} escape '\\'` : undefined,
    /^a-\d+$/i.test(term) ? eq(assets.code, term.toUpperCase()) : undefined,
    matchedTechniqueIds.length ? sql`${assets.id} = any(array(select a.asset_id from annotations a
      where a.rejected_at is null and a.technique_id = any(array[${sql.join(
        matchedTechniqueIds.map(id => sql`${id}::uuid`), sql`, `,
      )}])))` : undefined,
    sql`${assets.id} = any(array(select u.id from assets u
      where u.search_vector is null and strpos(${unindexedBody}, ${term}) > 0))`,
  ) : undefined
  const filters = and(
    readable, match,
    params.mediaType && eq(assets.mediaType, params.mediaType),
    params.licenseType && eq(assets.licenseType, params.licenseType),
    params.domains?.length ? annotated(db, inArray(domains.slug, params.domains), true) : undefined,
    params.techniqueIds?.length ? annotated(db, inArray(annotations.techniqueId, params.techniqueIds)) : undefined,
    params.excludeTechniqueIds?.length
      ? not(annotated(db, inArray(annotations.techniqueId, params.excludeTechniqueIds))) : undefined,
    params.useTags?.length ? arrayOverlaps(assets.useTags, params.useTags) : undefined,
    params.styleTags?.length ? arrayOverlaps(assets.styleTags, params.styleTags) : undefined,
  )
  const rank = ts ? sql`case when ${assets.searchVector} @@ ${ts}
    then coalesce(ts_rank_cd(${assets.searchVector}, ${ts}), 0) else 0::real end` : sql`0::real`
  const quality = [desc(annotated(db, eq(annotations.state, 'CONFIRMED'))),
    desc(assets.completeness), desc(assets.citationCount), desc(rank)]
  const order = params.sort === 'newest' ? newest : params.sort === 'citations'
    ? [desc(assets.citationCount), ...newest]
    : [...(params.sort === 'featured' ? featured : []), ...quality, ...newest]
  const [rows, [total]] = await Promise.all([
    db.select(galleryCardFields).from(assets).where(filters).orderBy(...order).offset(offset).limit(limit + 1),
    db.select({ value: count() }).from(assets).where(filters),
  ])
  return {
    matchedTechniques, items: rows.slice(0, limit), totalCount: total?.value ?? 0,
    nextCursor: rows.length > limit ? String(offset + limit) : null,
  }
}

export async function getSearchSuggestions(db: GlimDbOrTx, actor: ActorContext,
  input: string | SearchAssetsParams = {}) {
  const params = typeof input === 'string' ? { query: input } : input
  const { matchedTechniques, items } = await searchAssets(db, actor, { ...params, limit: params.limit ?? 6 })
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
  const [hero] = await db.select(galleryCardFields).from(assets).where(readable).orderBy(...order).limit(1)
  const heroAsset = hero ?? null
  const frequency = countDistinct(assets.id)
  const [curatedAssets, frequent, recentActivity] = await Promise.all([
    db.select(galleryCardFields).from(assets).where(and(readable, hero && ne(assets.id, hero.id),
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
