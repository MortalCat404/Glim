import { randomUUID } from 'node:crypto'
import {
  DomainDtoSchema, DomainSlugSchema, MergeTechniqueRequestSchema, ProposedTechniquesResponseSchema,
  ProposeTechniqueRequestSchema, TechniqueDtoSchema, TechniqueRelationDtoSchema, type ActorContext, type DomainDto, type DomainSlug,
  type Locale, type MotionParams, type MergeTechniqueRequest, type ProposeTechniqueRequest, type TaxonomySnapshotDto,
  type TechniqueDto,
} from '@glim/contracts'
import {
  annotations, assets, domainEvents, domains, spaces, techniqueRelations, techniques, users,
  type GlimDbOrTx, type GlimTx,
} from '@glim/db'
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { auditService } from '../audit/index.js'
import { buildMcpCatalogAssetsWhere, buildReadableAssetsWhere, policyService } from '../policy/index.js'
import { buildSimpleTsQuery, formatSearchTokens, tokenizeBilingualText } from '../search/tokenizer.js'

export class TaxonomyError extends Error {
  constructor(readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'VALIDATION_ERROR',
    readonly status: 403 | 404 | 409 | 400) { super(code) }
}

// Public projections never publish a raw demo FK. Only a checked detail can supply it.
const techniqueFields = TechniqueDtoSchema.strip()
const relationFields = TechniqueRelationDtoSchema.strip()
export function publicTechnique(row: typeof techniques.$inferSelect): TechniqueDto {
  return techniqueFields.parse({ ...row, demoAssetId: null })
}

export function catalogWhere(actor: ActorContext, now: Date) {
  return actor.type === 'mcp' ? buildMcpCatalogAssetsWhere(actor, now) : buildReadableAssetsWhere(actor, now)
}

// No storage keys, processing errors, or internal search columns in gallery responses.
export const galleryFields = {
  id: assets.id, code: assets.code, title: assets.title, whySaved: assets.whySaved,
  mediaType: assets.mediaType, licenseType: assets.licenseType, spaceType: assets.spaceType,
  status: assets.status, processState: assets.processState, currentVersion: assets.currentVersion,
  width: assets.width, height: assets.height, durationMs: assets.durationMs, thumbHash: assets.thumbHash,
  dominantColors: assets.dominantColors, motionKind: assets.motionKind, motionCode: assets.motionCode,
  motionIdea: assets.motionIdea, motionParams: sql<MotionParams | null>`${assets.motionParams}`,
  useTags: assets.useTags, styleTags: assets.styleTags, isFeatured: assets.isFeatured,
  citationCount: assets.citationCount, completeness: assets.completeness,
  createdAt: assets.createdAt, updatedAt: assets.updatedAt,
}

// A new database has the enum but no domain rows. Keep GET read-only and materialize
// a missing canonical domain only when a proposal actually needs its foreign key.
const domainNames: Record<DomainSlug, [string, string]> = {
  camera_movement: ['运镜', 'Camera movement'], lighting: ['打光', 'Lighting'],
  composition: ['构图', 'Composition'], color: ['色彩', 'Color'], motion: ['动效', 'Motion'],
  editing: ['剪辑', 'Editing'], typography: ['排版', 'Typography'],
}
const builtins = DomainSlugSchema.options.map((slug, index): DomainDto => ({
  slug, id: 'be16a197-b268-4599-8530-00000000000' + (index + 1),
  nameZh: domainNames[slug][0], nameEn: domainNames[slug][1], sortOrder: index + 1,
}))

export async function getTaxonomySnapshot(db: GlimDbOrTx): Promise<TaxonomySnapshotDto> {
  const [stored, active, links] = await Promise.all([
    db.select().from(domains).orderBy(domains.sortOrder),
    db.select().from(techniques).where(eq(techniques.status, 'ACTIVE')).orderBy(techniques.code),
    db.select().from(techniqueRelations).orderBy(techniqueRelations.id),
  ])
  const ids = new Set(active.map(row => row.id))
  const visible = links.filter(link => ids.has(link.techniqueId) && ids.has(link.relatedTechniqueId))
  const updated = [...stored, ...active, ...visible].reduce((time, row) =>
    Math.max(time, ('updatedAt' in row ? row.updatedAt : row.createdAt).getTime()), 0)
  return {
    updatedAt: new Date(updated).toISOString(),
    domains: builtins.map(fallback => DomainDtoSchema.strip().parse(
      stored.find(row => row.slug === fallback.slug) ?? fallback,
    )).sort((a, b) => a.sortOrder - b.sortOrder),
    techniques: active.map(publicTechnique),
    relations: visible.map(row => relationFields.parse(row)),
  }
}

export interface TechniqueSearchParams {
  query: string
  domain?: DomainSlug | undefined
  locale?: Locale | undefined
  cursor?: string | undefined
  limit?: number | undefined
}

export function pageBounds({ cursor, limit = 24 }: { cursor?: string | undefined; limit?: number | undefined }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (cursor != null && !/^\d{1,9}$/.test(cursor))) {
    throw new TaxonomyError('VALIDATION_ERROR', 400)
  }
  return { offset: Number(cursor ?? 0), limit }
}

export function searchTerm(query: string) {
  const term = query.normalize('NFKC').trim().toLowerCase()
  if (term.length > 256 || term.includes('\0')) throw new TaxonomyError('VALIDATION_ERROR', 400)
  const words = buildSimpleTsQuery(tokenizeBilingualText(term))
  return { term, ts: words ? sql`to_tsquery('simple', ${words})` : null }
}

// Shared by the pinned results and the unbounded annotation predicate. A display
// page limit must never restrict the set of asset matches.
export function techniqueMatch(query: string) {
  const { term, ts } = searchTerm(query)
  const t = techniques
  const names = sql`lower(concat_ws(' ', ${t.nameZh}, ${t.nameEn}, array_to_string(${t.aliasesZh}, ' '),
    array_to_string(${t.aliasesEn}, ' ')))`
  const body = sql`lower(concat_ws(' ', ${names}, ${t.summaryZh}, ${t.summaryEn}, ${t.searchTokens}))`
  // Score aliases independently. Comparing a short phrase to the entire
  // document penalizes techniques with long summaries or many other aliases.
  const similarity = sql`greatest(similarity(${t.searchTokens}, ${term}), similarity(lower(${t.nameEn}), ${term}),
    similarity(${t.nameZh}, ${term}), similarity(${body}, ${term}),
    (select max(similarity(lower(a.phrase), ${term}))
      from unnest(${t.aliasesZh} || ${t.aliasesEn}) as a(phrase)))`
  const matches = !term ? undefined : or(sql`strpos(${body}, ${term}) > 0`,
    ts ? sql`${t.searchVector} @@ ${ts}` : undefined, sql`${similarity} > 0.2`)
  const score = !term ? sql`0::real` : sql`(case when ${term} = any(array[lower(${t.nameZh}), lower(${t.nameEn})]) then 4
    when strpos(${names}, ${term}) > 0 then 2 else 0 end + ${similarity} +
    ${ts ? sql`coalesce(ts_rank_cd(${t.searchVector}, ${ts}), 0)` : sql`0`})`
  return { matches, score }
}

export async function searchTechniques(db: GlimDbOrTx, params: TechniqueSearchParams) {
  const { offset, limit } = pageBounds(params)
  const { matches, score } = techniqueMatch(params.query)
  const rows = await db.select({ technique: techniques }).from(techniques)
    .innerJoin(domains, eq(techniques.domainId, domains.id))
    .where(and(eq(techniques.status, 'ACTIVE'), params.domain && eq(domains.slug, params.domain), matches))
    .orderBy(desc(score), asc(params.locale === 'en' ? techniques.nameEn : techniques.nameZh), techniques.id)
    .offset(offset).limit(limit + 1)
  return {
    items: rows.slice(0, limit).map(row => publicTechnique(row.technique)),
    nextCursor: rows.length > limit ? String(offset + limit) : null,
  }
}

async function readableDemo(db: GlimDbOrTx, actor: ActorContext, id: string | null, now: Date) {
  if (!id) return null
  const [row] = await db.select({ asset: galleryFields, ownerId: assets.ownerId,
    spaceId: assets.spaceId, embargo: spaces.embargoUntil }).from(assets)
    .leftJoin(spaces, eq(spaces.id, assets.spaceId))
    .where(and(catalogWhere(actor, now), eq(assets.id, id)))
  if (!row) return null
  const { asset, spaceId, ownerId, embargo } = row
  const { capabilities } = policyService.evaluateAsset(actor, {
    ...asset, spaceId, ownerId, spaceEmbargoUntil: embargo?.toISOString() ?? null,
  }, now)
  return capabilities.canView ? asset : null
}

export async function getTechniqueDetail(db: GlimDbOrTx, actor: ActorContext, techniqueId: string) {
  const [row] = await db.select().from(techniques)
    .where(and(eq(techniques.id, techniqueId), eq(techniques.status, 'ACTIVE')))
  if (!row) throw new TaxonomyError('NOT_FOUND', 404)
  const now = new Date()
  const r = techniqueRelations
  const [demoAsset, links, examples] = await Promise.all([
    readableDemo(db, actor, row.demoAssetId, now),
    db.select({ relation: r, target: techniques }).from(r)
      .innerJoin(techniques, and(eq(techniques.status, 'ACTIVE'), or(
        and(eq(r.techniqueId, row.id), eq(r.relatedTechniqueId, techniques.id)),
        and(eq(r.relatedTechniqueId, row.id), eq(r.techniqueId, techniques.id)),
      ))),
    db.select({ asset: galleryFields, annotation: {
      id: annotations.id, techniqueId: annotations.techniqueId, scopeType: annotations.scopeType,
      startMs: annotations.startMs, endMs: annotations.endMs, region: annotations.region,
    } }).from(assets).innerJoin(annotations, eq(annotations.assetId, assets.id))
      .where(and(catalogWhere(actor, now), eq(annotations.techniqueId, row.id),
        eq(annotations.state, 'CONFIRMED'), isNull(annotations.rejectedAt)))
      .orderBy(desc(assets.isFeatured), desc(assets.citationCount), annotations.id).limit(12),
  ])
  // Deduplicate bidirectional rows per (type, target.id), preferring forward rows (techniqueId === row.id).
  const uniqueLinks = new Map<string, (typeof links)[number]>()
  for (const entry of links) {
    const key = `${entry.relation.type}:${entry.target.id}`
    const existing = uniqueLinks.get(key)
    if (!existing || (entry.relation.techniqueId === row.id && existing.relation.techniqueId !== row.id)) {
      uniqueLinks.set(key, entry)
    }
  }
  return {
    technique: { ...publicTechnique(row), demoAssetId: demoAsset?.id ?? null },
    relations: [...uniqueLinks.values()].map(({ relation, target }) => ({
      ...relationFields.parse(relation), techniqueId: row.id, relatedTechniqueId: target.id,
      target: publicTechnique(target),
    })),
    demoAsset, examples, canManageTaxonomy: policyService.canManageTaxonomy(actor),
  }
}

async function requireWriter(tx: GlimTx, actor: ActorContext, manage: boolean) {
  if (actor.type !== 'web' || actor.status !== 'ACTIVE' || (manage && !policyService.canManageTaxonomy(actor))) {
    throw new TaxonomyError('FORBIDDEN', 403)
  }
  const [user] = await tx.select({ role: users.role, status: users.status }).from(users)
    .where(eq(users.id, actor.userId)).for('share')
  if (!user || user.status !== 'ACTIVE' || (manage && !policyService.canManageTaxonomy({ ...actor, ...user }))) {
    throw new TaxonomyError('FORBIDDEN', 403)
  }
}

async function recordChange(tx: GlimTx, actor: ActorContext, requestId: string, resourceId: string,
  operation: 'propose' | 'approve' | 'reject' | 'merge', targetId?: string) {
  // The frozen action enum groups proposals and review decisions; retain the transition explicitly.
  await auditService.record(tx, {
    actorType: 'web', actorUserId: actor.userId, requestId, outcome: 'SUCCESS',
    action: operation === 'merge' ? 'TECHNIQUE_MERGE' : 'TECHNIQUE_PROPOSE',
    resourceType: 'TECHNIQUE', resourceId, details: { operation, ...(targetId && { targetId }) },
  })
  await tx.insert(domainEvents).values({ type: 'TAXONOMY_CHANGED', resourceId })
}

function indexFields(row: Pick<TechniqueDto, 'nameZh' | 'nameEn' | 'summaryZh' | 'summaryEn' | 'aliasesZh' | 'aliasesEn'>) {
  const phrases = [row.nameZh, row.nameEn, ...row.aliasesZh, ...row.aliasesEn]
  const searchTokens = formatSearchTokens([...phrases, row.summaryZh, row.summaryEn], phrases)
  return { searchTokens, searchVector: sql`to_tsvector('simple', ${searchTokens})` }
}

export async function proposeTechnique(db: GlimDbOrTx, actor: ActorContext, input: ProposeTechniqueRequest, requestId: string) {
  const data = ProposeTechniqueRequestSchema.parse(input)
  return db.transaction(async tx => {
    await requireWriter(tx, actor, false)
    if (data.demoAssetId && !await readableDemo(tx, actor, data.demoAssetId, new Date())) {
      throw new TaxonomyError('NOT_FOUND', 404)
    }
    const builtin = builtins.find(domain => domain.id === data.domainId)
    if (builtin) await tx.insert(domains).values(builtin).onConflictDoNothing()
    const [domain] = await tx.select({ id: domains.id }).from(domains)
      .where(builtin ? eq(domains.slug, builtin.slug) : eq(domains.id, data.domainId))
    if (!domain) throw new TaxonomyError('NOT_FOUND', 404)
    const fields = {
      nameZh: data.nameZh ?? data.nameEn!, nameEn: data.nameEn ?? data.nameZh!,
      summaryZh: data.summaryZh ?? '', summaryEn: data.summaryEn ?? '', aliasesZh: [], aliasesEn: [],
    }
    // No sequence in the frozen schema. Serialize allocation across API instances.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.technique.code'))`)
    const [row] = await tx.insert(techniques).values({
      ...fields, ...indexFields(fields), proposedBy: actor.userId, status: 'PROPOSED',
      demoAssetId: data.demoAssetId ?? null, domainId: domain.id,
      code: sql`(select 'T-' || (coalesce(max(substring(code from 3)::numeric), 0) + 1) from techniques)`,
    }).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    await recordChange(tx, actor, requestId, row.id, 'propose')
    return publicTechnique(row)
  })
}

export async function listProposedTechniques(db: GlimDbOrTx, actor: ActorContext) {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const rows = await tx.select().from(techniques).where(eq(techniques.status, 'PROPOSED'))
      .orderBy(desc(techniques.createdAt), desc(techniques.id))
    return ProposedTechniquesResponseSchema.parse({ items: rows.map(publicTechnique) })
  })
}

export async function rejectTechnique(db: GlimDbOrTx, actor: ActorContext, techniqueId: string,
  requestId: string = randomUUID()) {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [proposal] = await tx.select({ status: techniques.status }).from(techniques)
      .where(eq(techniques.id, techniqueId)).for('update')
    if (!proposal) throw new TaxonomyError('NOT_FOUND', 404)
    if (proposal.status !== 'PROPOSED') throw new TaxonomyError('CONFLICT', 409)
    const [row] = await tx.update(techniques).set({ status: 'DEPRECATED', updatedAt: new Date() })
      .where(eq(techniques.id, techniqueId)).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    await recordChange(tx, actor, requestId, row.id, 'reject')
    return publicTechnique(row)
  })
}

export async function approveTechnique(db: GlimDbOrTx, actor: ActorContext, techniqueId: string, requestId: string) {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [row] = await tx.update(techniques)
      .set({ status: 'ACTIVE', approvedBy: actor.userId, updatedAt: new Date() })
      .where(and(eq(techniques.id, techniqueId), eq(techniques.status, 'PROPOSED'))).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    await recordChange(tx, actor, requestId, row.id, 'approve')
    return publicTechnique(row)
  })
}

export async function mergeTechnique(db: GlimDbOrTx, actor: ActorContext, input: MergeTechniqueRequest, requestId: string) {
  const { sourceId, targetId } = MergeTechniqueRequestSchema.parse(input)
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    // Lock in canonical order, including for simultaneous A -> B and B -> A.
    const rows = await tx.select().from(techniques).where(inArray(techniques.id, [sourceId, targetId]))
      .orderBy(techniques.id).for('update')
    const source = rows.find(row => row.id === sourceId.toLowerCase())
    const target = rows.find(row => row.id === targetId.toLowerCase())
    if (!source || !target) throw new TaxonomyError('NOT_FOUND', 404)
    if (source.id === target.id || !['ACTIVE', 'PROPOSED'].includes(source.status) || target.status !== 'ACTIVE') {
      throw new TaxonomyError('CONFLICT', 409)
    }
    const aliases = {
      aliasesZh: [...new Set([...target.aliasesZh, ...source.aliasesZh, source.nameZh])],
      aliasesEn: [...new Set([...target.aliasesEn, ...source.aliasesEn, source.nameEn])],
    }
    const updatedAt = new Date()
    await tx.update(annotations).set({ techniqueId: target.id, updatedAt }).where(eq(annotations.techniqueId, source.id))
    const [merged] = await tx.update(techniques).set({
      ...aliases, ...indexFields({ ...target, ...aliases }), updatedAt,
    }).where(eq(techniques.id, target.id)).returning()
    if (!merged) throw new TaxonomyError('CONFLICT', 409)
    await tx.update(techniques).set({ status: 'MERGED', mergedIntoId: target.id, updatedAt })
      .where(eq(techniques.id, source.id))
    await recordChange(tx, actor, requestId, source.id, 'merge', target.id)
    return publicTechnique(merged)
  })
}
