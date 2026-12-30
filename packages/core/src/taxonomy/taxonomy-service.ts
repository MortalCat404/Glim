import { randomUUID } from 'node:crypto'
import {
  CheckSimilarTechniquesRequestSchema, CheckSimilarTechniquesResponseSchema, CreateTechniqueRequestSchema,
  DomainDtoSchema, DomainSlugSchema, MergeTechniqueImpactResponseSchema, MergeTechniqueRequestSchema,
  MyProposalsResponseSchema, ProposedTechniquesResponseSchema, ProposeTechniqueRequestSchema,
  RejectTechniqueRequestSchema, SetTechniqueDemoRequestSchema, TaxonomyCurationWorkspaceResponseSchema,
  TechniqueDtoSchema, TechniqueRelationDtoSchema, UpdateTechniqueRequestSchema,
  type ActorContext, type CheckSimilarTechniquesRequest, type CreateTechniqueRequest, type CurationDemoSummary,
  type DomainDto, type DomainSlug, type Locale, type MergeTechniqueImpactResponse, type MergeTechniqueRequest,
  type MotionParams, type MyProposalsResponse, type ProposeTechniqueRequest, type SetTechniqueDemoRequest,
  type TaxonomyCurationWorkspaceResponse, type TaxonomySnapshotDto, type TechniqueDto, type UpdateTechniqueRequest,
} from '@glim/contracts'
import {
  annotations, assets, auditLogs, domainEvents, domains, spaces, techniqueRelations, techniques, users,
  type GlimDbOrTx, type GlimTx,
} from '@glim/db'
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { auditService } from '../audit/index.js'
import { lockSearchTargets, refreshLockedAssetSearch } from '../ingest/asset-search.js'
import { buildMcpCatalogAssetsWhere, buildReadableAssetsWhere, policyService } from '../policy/index.js'
import { buildSimpleTsQuery, formatSearchTokens, tokenizeBilingualText } from '../search/tokenizer.js'
import { findSimilarTechniquesInList } from './similarity.js'

export class TaxonomyError extends Error {
  constructor(readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'VALIDATION_ERROR',
    readonly status: 403 | 404 | 409 | 400) { super(code) }
}

// Public projections never publish a raw demo FK. Only a checked detail or authorized curation read can supply it.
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
  mediaType: assets.mediaType, origin: assets.origin, licenseType: assets.licenseType, spaceType: assets.spaceType,
  status: assets.status, processState: assets.processState, currentVersion: assets.currentVersion,
  width: assets.width, height: assets.height, durationMs: assets.durationMs, thumbHash: assets.thumbHash,
  dominantColors: assets.dominantColors, motionKind: assets.motionKind, motionCode: assets.motionCode,
  motionIdea: assets.motionIdea, motionParams: sql<MotionParams | null>`${assets.motionParams}`,
  useTags: assets.useTags, styleTags: assets.styleTags, isFeatured: assets.isFeatured,
  citationCount: assets.citationCount, completeness: assets.completeness,
  createdAt: assets.createdAt, updatedAt: assets.updatedAt,
}

// A new database has the enum but no domain rows. Keep GET read-only and materialize
// a missing canonical domain only when a write actually needs its foreign key.
const domainNames: Record<DomainSlug, [string, string]> = {
  motion: ['动态图形', 'Motion graphics'],
  web_interaction: ['网页交互', 'Web & LP effects'],
  camera_movement: ['运镜与剪辑', 'Camera & editing'],
  lighting: ['摄影光色', 'Photo & lighting'],
  art_style: ['画风材质', 'Art styles & shaders'],
  diagram: ['图解图表', 'Diagrams & charts'],
  composition: ['构图', 'Composition'],
  color: ['色彩', 'Color'],
  editing: ['剪辑', 'Editing'],
  typography: ['排版', 'Typography'],
  ui_component: ['UI 组件', 'UI components'],
}
const domainSortOrder: Record<DomainSlug, number> = {
  motion: 1, web_interaction: 2, camera_movement: 3, lighting: 4, art_style: 5, diagram: 6,
  composition: 7, color: 8, editing: 9, typography: 10, ui_component: 11,
}
const builtins = DomainSlugSchema.options.map((slug, index): DomainDto => ({
  slug, id: `be16a197-b268-4599-8530-${String(index + 1).padStart(12, '0')}`,
  nameZh: domainNames[slug][0], nameEn: domainNames[slug][1], sortOrder: domainSortOrder[slug],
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

export async function checkSimilarTechniques(db: GlimDbOrTx, rawInput: CheckSimilarTechniquesRequest) {
  const input = CheckSimilarTechniquesRequestSchema.parse(rawInput)
  const rows = await db.select().from(techniques).where(eq(techniques.status, 'ACTIVE'))
  const matches = findSimilarTechniquesInList(rows.map(publicTechnique), input)
  return CheckSimilarTechniquesResponseSchema.parse({ matches })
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

async function assertPromotableDemo(tx: GlimTx, actor: ActorContext, assetId: string, now = new Date()) {
  const [row] = await tx.select({ asset: assets, embargo: spaces.embargoUntil }).from(assets)
    .leftJoin(spaces, eq(spaces.id, assets.spaceId))
    .where(eq(assets.id, assetId)).for('share', { of: assets })
  if (!row) throw new TaxonomyError('NOT_FOUND', 404)
  const decision = policyService.evaluateAsset(actor, {
    ...row.asset, spaceEmbargoUntil: row.embargo?.toISOString() ?? null,
  }, now)
  if (!decision.capabilities.canView) throw new TaxonomyError('NOT_FOUND', 404)
  if (row.asset.status !== 'ACTIVE' || decision.effectiveSpaceType !== 'TEAM_PUBLIC'
    || row.asset.licenseType === 'CONFIDENTIAL') {
    throw new TaxonomyError('FORBIDDEN', 403)
  }
  return row.asset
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

type TaxonomyOperation =
  | 'propose' | 'create' | 'update' | 'approve' | 'reject' | 'reopen'
  | 'deprecate' | 'restore' | 'set_demo' | 'merge'

async function recordChange(tx: GlimTx, actor: ActorContext, requestId: string, resourceId: string,
  operation: TaxonomyOperation, extra?: Record<string, string | number | boolean>) {
  // The frozen action enum groups proposals and review decisions; retain the transition explicitly.
  await auditService.record(tx, {
    actorType: 'web', actorUserId: actor.userId, requestId, outcome: 'SUCCESS',
    action: operation === 'merge' ? 'TECHNIQUE_MERGE' : 'TECHNIQUE_PROPOSE',
    resourceType: 'TECHNIQUE', resourceId, details: { operation, ...extra },
  })
  await tx.insert(domainEvents).values({ type: 'TAXONOMY_CHANGED', resourceId })
}

function indexFields(row: Pick<TechniqueDto, 'nameZh' | 'nameEn' | 'summaryZh' | 'summaryEn' | 'aliasesZh' | 'aliasesEn'>) {
  const phrases = [row.nameZh, row.nameEn, ...row.aliasesZh, ...row.aliasesEn]
  const searchTokens = formatSearchTokens([...phrases, row.summaryZh, row.summaryEn], phrases)
  return { searchTokens, searchVector: sql`to_tsvector('simple', ${searchTokens})` }
}

function dedupeStrings(values: readonly string[] | undefined): string[] {
  if (!values) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of values) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = trimmed.normalize('NFKC').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

async function resolveDomainId(tx: GlimTx, domainId: string) {
  const builtin = builtins.find(domain => domain.id === domainId)
  if (builtin) await tx.insert(domains).values(builtin).onConflictDoNothing()
  const [domain] = await tx.select({ id: domains.id }).from(domains)
    .where(builtin ? eq(domains.slug, builtin.slug) : eq(domains.id, domainId))
  if (!domain) throw new TaxonomyError('NOT_FOUND', 404)
  return domain.id
}

async function replaceConfusableRelations(
  tx: GlimTx,
  techniqueId: string,
  items: NonNullable<UpdateTechniqueRequest['confusableRelations']>,
) {
  const uniqueIds = [...new Set(items.map(item => item.relatedTechniqueId.toLowerCase()))]
  if (uniqueIds.includes(techniqueId.toLowerCase())) throw new TaxonomyError('VALIDATION_ERROR', 400)
  if (uniqueIds.length) {
    const existing = await tx.select({ id: techniques.id }).from(techniques)
      .where(and(inArray(techniques.id, uniqueIds), eq(techniques.status, 'ACTIVE')))
    if (existing.length !== uniqueIds.length) throw new TaxonomyError('NOT_FOUND', 404)
  }
  await tx.delete(techniqueRelations).where(and(
    eq(techniqueRelations.type, 'CONFUSABLE'),
    or(eq(techniqueRelations.techniqueId, techniqueId), eq(techniqueRelations.relatedTechniqueId, techniqueId)),
  ))
  const seen = new Set<string>()
  for (const item of items) {
    const targetId = item.relatedTechniqueId.toLowerCase()
    if (seen.has(targetId)) continue
    seen.add(targetId)
    await tx.insert(techniqueRelations).values({
      techniqueId,
      relatedTechniqueId: targetId,
      type: 'CONFUSABLE',
      comparisonNoteZh: item.comparisonNoteZh ?? null,
      comparisonNoteEn: item.comparisonNoteEn ?? null,
    }).onConflictDoNothing()
  }
}

export async function proposeTechnique(db: GlimDbOrTx, actor: ActorContext, input: ProposeTechniqueRequest, requestId: string) {
  const data = ProposeTechniqueRequestSchema.parse(input)
  return db.transaction(async tx => {
    await requireWriter(tx, actor, false)
    const attachedAssetId = data.demoAssetId ?? data.sourceAssetId ?? null
    if (attachedAssetId && !await readableDemo(tx, actor, attachedAssetId, new Date())) {
      throw new TaxonomyError('NOT_FOUND', 404)
    }
    const domainId = await resolveDomainId(tx, data.domainId)
    const fields = {
      nameZh: data.nameZh ?? data.nameEn!, nameEn: data.nameEn ?? data.nameZh!,
      summaryZh: data.summaryZh ?? '', summaryEn: data.summaryEn ?? '',
      implementationGuideZh: data.implementationGuideZh ?? '', implementationGuideEn: data.implementationGuideEn ?? '',
      promptSnippetZh: data.promptSnippetZh ?? '', promptSnippetEn: data.promptSnippetEn ?? '',
      aliasesZh: dedupeStrings(data.aliasesZh), aliasesEn: dedupeStrings(data.aliasesEn),
    }
    // No sequence in the frozen schema. Serialize allocation across API instances.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.technique.code'))`)
    const [row] = await tx.insert(techniques).values({
      ...fields, ...indexFields(fields), proposedBy: actor.userId, status: 'PROPOSED',
      demoAssetId: attachedAssetId, domainId,
      code: sql`(select 'T-' || (coalesce(max(substring(code from 3)::numeric), 0) + 1) from techniques)`,
    }).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    const extra: Record<string, string | number | boolean> = {}
    if (data.sourceAssetId) extra.sourceAssetId = data.sourceAssetId
    if (data.segmentStartMs !== undefined) extra.segmentStartMs = data.segmentStartMs
    if (data.segmentEndMs !== undefined) extra.segmentEndMs = data.segmentEndMs
    if (data.suggestedAliasForId) extra.suggestedAliasForId = data.suggestedAliasForId
    await recordChange(tx, actor, requestId, row.id, 'propose', Object.keys(extra).length ? extra : undefined)
    return publicTechnique(row)
  })
}

export async function createTechnique(db: GlimDbOrTx, actor: ActorContext, input: CreateTechniqueRequest, requestId: string) {
  const data = CreateTechniqueRequestSchema.parse(input)
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    if (data.demoAssetId) await assertPromotableDemo(tx, actor, data.demoAssetId)
    const domainId = await resolveDomainId(tx, data.domainId)
    const fields = {
      nameZh: data.nameZh ?? data.nameEn!,
      nameEn: data.nameEn ?? data.nameZh!,
      aliasesZh: dedupeStrings(data.aliasesZh),
      aliasesEn: dedupeStrings(data.aliasesEn),
      summaryZh: data.summaryZh ?? '',
      summaryEn: data.summaryEn ?? '',
      implementationGuideZh: data.implementationGuideZh ?? '',
      implementationGuideEn: data.implementationGuideEn ?? '',
      promptSnippetZh: data.promptSnippetZh ?? '',
      promptSnippetEn: data.promptSnippetEn ?? '',
      rhythmTags: dedupeStrings(data.rhythmTags),
    }
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.technique.code'))`)
    const [row] = await tx.insert(techniques).values({
      ...fields, ...indexFields(fields), status: 'ACTIVE', approvedBy: actor.userId,
      demoAssetId: data.demoAssetId ?? null, domainId,
      code: sql`(select 'T-' || (coalesce(max(substring(code from 3)::numeric), 0) + 1) from techniques)`,
    }).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    if (data.confusableRelations?.length) await replaceConfusableRelations(tx, row.id, data.confusableRelations)
    await recordChange(tx, actor, requestId, row.id, 'create')
    return { ...publicTechnique(row), demoAssetId: row.demoAssetId }
  })
}

export async function updateTechnique(
  db: GlimDbOrTx, actor: ActorContext, techniqueId: string, input: UpdateTechniqueRequest, requestId: string,
) {
  const data = UpdateTechniqueRequestSchema.parse(input)
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [current] = await tx.select().from(techniques).where(eq(techniques.id, techniqueId)).for('update')
    if (!current) throw new TaxonomyError('NOT_FOUND', 404)
    if (current.status === 'MERGED') throw new TaxonomyError('CONFLICT', 409)
    const domainId = data.domainId ? await resolveDomainId(tx, data.domainId) : current.domainId
    if (data.demoAssetId) await assertPromotableDemo(tx, actor, data.demoAssetId)
    const next = {
      domainId,
      nameZh: data.nameZh ?? current.nameZh,
      nameEn: data.nameEn ?? current.nameEn,
      aliasesZh: data.aliasesZh !== undefined ? dedupeStrings(data.aliasesZh) : current.aliasesZh,
      aliasesEn: data.aliasesEn !== undefined ? dedupeStrings(data.aliasesEn) : current.aliasesEn,
      summaryZh: data.summaryZh !== undefined ? data.summaryZh : current.summaryZh,
      summaryEn: data.summaryEn !== undefined ? data.summaryEn : current.summaryEn,
      implementationGuideZh: data.implementationGuideZh !== undefined ? data.implementationGuideZh : current.implementationGuideZh,
      implementationGuideEn: data.implementationGuideEn !== undefined ? data.implementationGuideEn : current.implementationGuideEn,
      promptSnippetZh: data.promptSnippetZh !== undefined ? data.promptSnippetZh : current.promptSnippetZh,
      promptSnippetEn: data.promptSnippetEn !== undefined ? data.promptSnippetEn : current.promptSnippetEn,
      rhythmTags: data.rhythmTags !== undefined ? dedupeStrings(data.rhythmTags) : current.rhythmTags,
      demoAssetId: data.demoAssetId !== undefined ? data.demoAssetId : current.demoAssetId,
    }
    const affected = await lockAttachedAssets(tx, [current.id])
    const [updated] = await tx.update(techniques).set({
      ...next, ...indexFields(next), updatedAt: new Date(),
    }).where(eq(techniques.id, current.id)).returning()
    if (!updated) throw new TaxonomyError('CONFLICT', 409)
    if (data.confusableRelations !== undefined) {
      await replaceConfusableRelations(tx, current.id, data.confusableRelations)
    }
    await refreshLockedAssetSearch(tx, affected)
    await recordChange(tx, actor, requestId, updated.id, 'update')
    return { ...publicTechnique(updated), demoAssetId: updated.demoAssetId }
  })
}

export async function setTechniqueDemo(
  db: GlimDbOrTx, actor: ActorContext, techniqueId: string, input: SetTechniqueDemoRequest, requestId: string,
) {
  const { assetId } = SetTechniqueDemoRequestSchema.parse(input)
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [current] = await tx.select().from(techniques).where(eq(techniques.id, techniqueId)).for('update')
    if (!current) throw new TaxonomyError('NOT_FOUND', 404)
    if (current.status !== 'ACTIVE') throw new TaxonomyError('CONFLICT', 409)
    if (assetId !== null) {
      const asset = await assertPromotableDemo(tx, actor, assetId)
      const existingNotes = await tx.select().from(annotations).where(and(
        eq(annotations.assetId, asset.id), eq(annotations.techniqueId, current.id), isNull(annotations.rejectedAt),
      ))
      const confirmed = existingNotes.find(n => n.state === 'CONFIRMED')
      if (!confirmed) {
        const ai = existingNotes[0]
        if (ai) {
          await tx.update(annotations).set({
            state: 'CONFIRMED', confirmedBy: actor.userId, confirmedAt: new Date(), updatedAt: new Date(),
          }).where(eq(annotations.id, ai.id))
        } else {
          await tx.insert(annotations).values({
            assetId: asset.id, techniqueId: current.id, scopeType: 'WHOLE', state: 'CONFIRMED',
            createdBy: actor.userId, confirmedBy: actor.userId, confirmedAt: new Date(),
          })
        }
        const locked = await lockSearchTargets(tx, eq(assets.id, asset.id))
        await refreshLockedAssetSearch(tx, locked)
        await tx.insert(domainEvents).values({ type: 'ANNOTATIONS_CHANGED', resourceId: asset.id })
      }
    }
    const [updated] = await tx.update(techniques).set({
      demoAssetId: assetId, updatedAt: new Date(),
    }).where(eq(techniques.id, current.id)).returning()
    if (!updated) throw new TaxonomyError('CONFLICT', 409)
    await recordChange(tx, actor, requestId, updated.id, 'set_demo', assetId ? { assetId } : { cleared: true })
    return { ...publicTechnique(updated), demoAssetId: updated.demoAssetId }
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
  requestId: string = randomUUID(), reason?: string) {
  const parsed = RejectTechniqueRequestSchema.parse(reason ? { reason } : {})
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [proposal] = await tx.select({ status: techniques.status }).from(techniques)
      .where(eq(techniques.id, techniqueId)).for('update')
    if (!proposal) throw new TaxonomyError('NOT_FOUND', 404)
    if (proposal.status !== 'PROPOSED') throw new TaxonomyError('CONFLICT', 409)
    const [row] = await tx.update(techniques).set({ status: 'DEPRECATED', updatedAt: new Date() })
      .where(eq(techniques.id, techniqueId)).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    await recordChange(tx, actor, requestId, row.id, 'reject', parsed.reason ? { reason: parsed.reason } : undefined)
    return publicTechnique(row)
  })
}

export async function reopenTechnique(db: GlimDbOrTx, actor: ActorContext, techniqueId: string, requestId: string) {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [current] = await tx.select({ status: techniques.status, proposedBy: techniques.proposedBy }).from(techniques)
      .where(eq(techniques.id, techniqueId)).for('update')
    if (!current) throw new TaxonomyError('NOT_FOUND', 404)
    if (current.status !== 'DEPRECATED' || !current.proposedBy) throw new TaxonomyError('CONFLICT', 409)
    const [row] = await tx.update(techniques).set({ status: 'PROPOSED', updatedAt: new Date() })
      .where(eq(techniques.id, techniqueId)).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    await recordChange(tx, actor, requestId, row.id, 'reopen')
    return publicTechnique(row)
  })
}

export async function deprecateTechnique(db: GlimDbOrTx, actor: ActorContext, techniqueId: string, requestId: string) {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [current] = await tx.select({ status: techniques.status }).from(techniques)
      .where(eq(techniques.id, techniqueId)).for('update')
    if (!current) throw new TaxonomyError('NOT_FOUND', 404)
    if (current.status !== 'ACTIVE') throw new TaxonomyError('CONFLICT', 409)
    const affected = await lockAttachedAssets(tx, [techniqueId])
    const [row] = await tx.update(techniques).set({ status: 'DEPRECATED', updatedAt: new Date() })
      .where(eq(techniques.id, techniqueId)).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    await refreshLockedAssetSearch(tx, affected)
    await recordChange(tx, actor, requestId, row.id, 'deprecate')
    return publicTechnique(row)
  })
}

export async function restoreTechnique(db: GlimDbOrTx, actor: ActorContext, techniqueId: string, requestId: string) {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [current] = await tx.select({ status: techniques.status }).from(techniques)
      .where(eq(techniques.id, techniqueId)).for('update')
    if (!current) throw new TaxonomyError('NOT_FOUND', 404)
    if (current.status !== 'DEPRECATED') throw new TaxonomyError('CONFLICT', 409)
    const affected = await lockAttachedAssets(tx, [techniqueId])
    const [row] = await tx.update(techniques).set({ status: 'ACTIVE', approvedBy: actor.userId, updatedAt: new Date() })
      .where(eq(techniques.id, techniqueId)).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    await refreshLockedAssetSearch(tx, affected)
    await recordChange(tx, actor, requestId, row.id, 'restore')
    return publicTechnique(row)
  })
}

// Annotation writers and the AI worker take the asset lock before the technique
// lock. Never wait in the opposite order, or skip a busy asset and leave it stale.
async function lockAttachedAssets(tx: GlimTx, ids: string[]) {
  try {
    return await lockSearchTargets(tx, inArray(assets.id, tx.select({ id: annotations.assetId }).from(annotations)
      .where(and(inArray(annotations.techniqueId, ids), isNull(annotations.rejectedAt)))))
  } catch (error) {
    if (error instanceof Error && (error.cause as { code?: string } | undefined)?.code === '55P03') {
      throw new TaxonomyError('CONFLICT', 409)
    }
    throw error
  }
}

export async function approveTechnique(db: GlimDbOrTx, actor: ActorContext, techniqueId: string, requestId: string) {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const [row] = await tx.update(techniques)
      .set({ status: 'ACTIVE', approvedBy: actor.userId, updatedAt: new Date() })
      .where(and(eq(techniques.id, techniqueId), eq(techniques.status, 'PROPOSED'))).returning()
    if (!row) throw new TaxonomyError('CONFLICT', 409)
    await refreshLockedAssetSearch(tx, await lockAttachedAssets(tx, [row.id]))
    await recordChange(tx, actor, requestId, row.id, 'approve')
    return publicTechnique(row)
  })
}

function annotationScopeKey(row: Pick<typeof annotations.$inferSelect, 'assetId' | 'scopeType' | 'startMs' | 'endMs' | 'region'>) {
  return `${row.assetId}|${row.scopeType}|${row.startMs ?? ''}|${row.endMs ?? ''}|${row.region ? JSON.stringify(row.region) : ''}`
}

function mergeNotesText(primary: string | null, secondary: string | null): string | null {
  const a = primary?.trim() ?? ''
  const b = secondary?.trim() ?? ''
  if (!a) return b || null
  if (!b || a === b || a.includes(b)) return a
  return `${a}\n${b}`
}

function mergeMotionParams(
  primary: MotionParams | null,
  secondary: MotionParams | null,
): MotionParams | null {
  if (!primary) return secondary
  if (!secondary) return primary
  const specPoints = [...new Set([...(primary.specPoints ?? []), ...(secondary.specPoints ?? [])])]
  return {
    ...secondary,
    ...primary,
    ...(primary.spring || secondary.spring ? { spring: { ...secondary.spring, ...primary.spring } } : {}),
    ...(specPoints.length ? { specPoints } : {}),
  }
}

export async function getMergeImpact(
  db: GlimDbOrTx, actor: ActorContext, sourceId: string, targetId: string,
): Promise<MergeTechniqueImpactResponse> {
  const parsed = MergeTechniqueRequestSchema.parse({ sourceId, targetId })
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const rows = await tx.select().from(techniques).where(inArray(techniques.id, [parsed.sourceId, parsed.targetId]))
    const source = rows.find(row => row.id === parsed.sourceId.toLowerCase())
    const target = rows.find(row => row.id === parsed.targetId.toLowerCase())
    if (!source || !target) throw new TaxonomyError('NOT_FOUND', 404)
    if (source.id === target.id || !['ACTIVE', 'PROPOSED'].includes(source.status) || target.status !== 'ACTIVE') {
      throw new TaxonomyError('CONFLICT', 409)
    }
    const [sourceNotes, targetNotes, rels] = await Promise.all([
      tx.select().from(annotations).where(and(eq(annotations.techniqueId, source.id), isNull(annotations.rejectedAt))),
      tx.select().from(annotations).where(and(eq(annotations.techniqueId, target.id), isNull(annotations.rejectedAt))),
      tx.select({ id: techniqueRelations.id }).from(techniqueRelations).where(or(
        eq(techniqueRelations.techniqueId, source.id),
        eq(techniqueRelations.relatedTechniqueId, source.id),
      )),
    ])
    const targetKeys = new Set(targetNotes.map(annotationScopeKey))
    const overlappingAnnotationCount = sourceNotes.filter(note => targetKeys.has(annotationScopeKey(note))).length
    const existingAliases = new Set([
      target.nameZh, target.nameEn, ...target.aliasesZh, ...target.aliasesEn,
    ].map(s => s.normalize('NFKC').trim().toLowerCase()))
    const added = new Set<string>()
    for (const candidate of [source.nameZh, source.nameEn, ...source.aliasesZh, ...source.aliasesEn]) {
      const norm = candidate.normalize('NFKC').trim().toLowerCase()
      if (norm && !existingAliases.has(norm)) added.add(norm)
    }
    return MergeTechniqueImpactResponseSchema.parse({
      sourceId: source.id,
      targetId: target.id,
      affectedAssetCount: new Set(sourceNotes.map(n => n.assetId)).size,
      annotationCount: sourceNotes.length,
      overlappingAnnotationCount,
      relationCount: rels.length,
      aliasCountToAdd: added.size,
    })
  })
}

export async function mergeTechnique(db: GlimDbOrTx, actor: ActorContext, input: MergeTechniqueRequest, requestId: string) {
  const parsed = MergeTechniqueRequestSchema.parse(input)
  const { sourceId, targetId } = parsed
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
    // The target gains aliases, including for assets already attached to it.
    const affected = await lockAttachedAssets(tx, [source.id, target.id])
    const aliases = {
      aliasesZh: [...new Set([...target.aliasesZh, ...source.aliasesZh, source.nameZh])],
      aliasesEn: [...new Set([...target.aliasesEn, ...source.aliasesEn, source.nameEn])],
    }
    const updatedAt = new Date()

    // Lossless annotation migration: preserve CONFIRMED status, motionParams, and notes on scope collisions.
    const [sourceNotes, targetNotes] = await Promise.all([
      tx.select().from(annotations).where(eq(annotations.techniqueId, source.id)),
      tx.select().from(annotations).where(and(eq(annotations.techniqueId, target.id), isNull(annotations.rejectedAt))),
    ])
    const targetByKey = new Map(targetNotes.map(row => [annotationScopeKey(row), row]))
    const moveIds: string[] = []
    for (const note of sourceNotes) {
      const collision = note.rejectedAt ? undefined : targetByKey.get(annotationScopeKey(note))
      if (!collision) {
        moveIds.push(note.id)
        continue
      }
      const nextState = collision.state === 'CONFIRMED' || note.state === 'CONFIRMED' ? 'CONFIRMED' as const : 'AI' as const
      await tx.update(annotations).set({
        state: nextState,
        confirmedBy: collision.confirmedBy ?? note.confirmedBy,
        confirmedAt: collision.confirmedAt ?? note.confirmedAt,
        note: mergeNotesText(collision.note, note.note),
        motionParams: mergeMotionParams(collision.motionParams, note.motionParams),
        updatedAt,
      }).where(eq(annotations.id, collision.id))
      await tx.delete(annotations).where(eq(annotations.id, note.id))
    }
    if (moveIds.length) {
      await tx.update(annotations).set({ techniqueId: target.id, updatedAt }).where(inArray(annotations.id, moveIds))
    }

    // Migrate non-self relations cleanly without leaving dangling or duplicate pairs.
    const [sourceLinks, targetLinks] = await Promise.all([
      tx.select().from(techniqueRelations).where(or(
        eq(techniqueRelations.techniqueId, source.id), eq(techniqueRelations.relatedTechniqueId, source.id),
      )),
      tx.select().from(techniqueRelations).where(or(
        eq(techniqueRelations.techniqueId, target.id), eq(techniqueRelations.relatedTechniqueId, target.id),
      )),
    ])
    const existingPairs = new Set(targetLinks.map(l => `${l.techniqueId}|${l.relatedTechniqueId}|${l.type}`))
    for (const link of sourceLinks) {
      const nextTech = link.techniqueId === source.id ? target.id : link.techniqueId
      const nextRel = link.relatedTechniqueId === source.id ? target.id : link.relatedTechniqueId
      const pairKey = `${nextTech}|${nextRel}|${link.type}`
      const reverseKey = `${nextRel}|${nextTech}|${link.type}`
      if (nextTech === nextRel || existingPairs.has(pairKey) || existingPairs.has(reverseKey)) {
        await tx.delete(techniqueRelations).where(eq(techniqueRelations.id, link.id))
      } else {
        existingPairs.add(pairKey)
        await tx.update(techniqueRelations).set({
          techniqueId: nextTech, relatedTechniqueId: nextRel,
        }).where(eq(techniqueRelations.id, link.id))
      }
    }

    // Carry over source demo to target if target lacks one and source demo is promotable.
    let nextDemoAssetId = target.demoAssetId
    if (!nextDemoAssetId && source.demoAssetId) {
      const candidate = await assertPromotableDemo(tx, actor, source.demoAssetId).catch(() => null)
      if (candidate) nextDemoAssetId = candidate.id
    }

    // When merging a proposal with an attached source/demo asset, also tag that asset with the target technique.
    const extraAffectedIds = [...affected]
    const attachAssetId = source.status === 'PROPOSED' && parsed.attachDemoAsset !== false
      ? (parsed.sourceAssetId ?? source.demoAssetId)
      : null
    if (attachAssetId) {
      const visible = await readableDemo(tx, actor, attachAssetId, updatedAt)
      if (visible) {
        const hasRange = parsed.segmentStartMs !== undefined && parsed.segmentEndMs !== undefined
        const scopeType = hasRange ? 'TIME_RANGE' as const : 'WHOLE' as const
        const startMs = hasRange ? parsed.segmentStartMs! : null
        const endMs = hasRange ? parsed.segmentEndMs! : null
        const key = `${attachAssetId}|${scopeType}|${startMs ?? ''}|${endMs ?? ''}|`
        if (!targetByKey.has(key)) {
          await tx.insert(annotations).values({
            assetId: attachAssetId, techniqueId: target.id, scopeType, startMs, endMs,
            state: 'CONFIRMED', createdBy: actor.userId, confirmedBy: actor.userId, confirmedAt: updatedAt,
          })
          const locked = await lockSearchTargets(tx, eq(assets.id, attachAssetId))
          for (const id of locked) if (!extraAffectedIds.includes(id)) extraAffectedIds.push(id)
          await tx.insert(domainEvents).values({ type: 'ANNOTATIONS_CHANGED', resourceId: attachAssetId })
        }
      }
    }

    // Flatten chained redirects so old merged entries never point to a ghost merged ID.
    await tx.update(techniques).set({ mergedIntoId: target.id, updatedAt })
      .where(eq(techniques.mergedIntoId, source.id))

    const [merged] = await tx.update(techniques).set({
      ...aliases, demoAssetId: nextDemoAssetId, ...indexFields({ ...target, ...aliases }), updatedAt,
    }).where(eq(techniques.id, target.id)).returning()
    if (!merged) throw new TaxonomyError('CONFLICT', 409)
    await tx.update(techniques).set({ status: 'MERGED', mergedIntoId: target.id, updatedAt })
      .where(eq(techniques.id, source.id))
    await refreshLockedAssetSearch(tx, extraAffectedIds)
    await recordChange(tx, actor, requestId, source.id, 'merge', { targetId: target.id })
    return publicTechnique(merged)
  })
}

async function readableDemoMap(tx: GlimTx, actor: ActorContext, ids: string[], now: Date): Promise<Map<string, CurationDemoSummary>> {
  const unique = [...new Set(ids)]
  if (!unique.length) return new Map()
  const rows = await tx.select({
    id: assets.id, code: assets.code, title: assets.title, mediaType: assets.mediaType,
    currentVersion: assets.currentVersion,
  }).from(assets).where(and(catalogWhere(actor, now), inArray(assets.id, unique)))
  return new Map(rows.map(row => [row.id, row]))
}

async function declineReasonMap(tx: GlimTx, techniqueIds: string[]): Promise<Map<string, string>> {
  if (!techniqueIds.length) return new Map()
  const logs = await tx.select({ resourceId: auditLogs.resourceId, details: auditLogs.details }).from(auditLogs)
    .where(and(
      eq(auditLogs.resourceType, 'TECHNIQUE'),
      eq(auditLogs.action, 'TECHNIQUE_PROPOSE'),
      inArray(auditLogs.resourceId, techniqueIds),
    ))
    .orderBy(desc(auditLogs.createdAt))
  const reasons = new Map<string, string>()
  for (const log of logs) {
    if (!log.resourceId || reasons.has(log.resourceId)) continue
    const details = log.details as { operation?: string; reason?: string } | null
    if (details?.operation === 'reject' && typeof details.reason === 'string' && details.reason.trim()) {
      reasons.set(log.resourceId, details.reason.trim())
    }
  }
  return reasons
}

export async function getCurationWorkspace(db: GlimDbOrTx, actor: ActorContext): Promise<TaxonomyCurationWorkspaceResponse> {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, true)
    const now = new Date()
    const [allRows, noteStats, relStats, proposers] = await Promise.all([
      tx.select().from(techniques).orderBy(desc(techniques.createdAt), asc(techniques.code)),
      tx.select({
        techniqueId: annotations.techniqueId,
        total: sql<number>`count(*)::int`,
        confirmedAssets: sql<number>`count(distinct case when ${annotations.state} = 'CONFIRMED' then ${annotations.assetId} end)::int`,
      }).from(annotations).where(isNull(annotations.rejectedAt)).groupBy(annotations.techniqueId),
      tx.select({
        techniqueId: techniqueRelations.techniqueId,
        relatedTechniqueId: techniqueRelations.relatedTechniqueId,
      }).from(techniqueRelations).where(eq(techniqueRelations.type, 'CONFUSABLE')),
      tx.select({ id: users.id, name: users.name }).from(users),
    ])

    const demoIds = allRows.map(r => r.demoAssetId).filter((id): id is string => Boolean(id))
    const deprecatedProposalIds = allRows.filter(r => r.status === 'DEPRECATED' && r.proposedBy).map(r => r.id)
    const [demos, reasons] = await Promise.all([
      readableDemoMap(tx, actor, demoIds, now),
      declineReasonMap(tx, deprecatedProposalIds),
    ])

    const userNames = new Map(proposers.map(u => [u.id, u.name]))
    const statsByTech = new Map(noteStats.map(s => [s.techniqueId, s]))
    const confusableByTech = new Map<string, Set<string>>()
    for (const rel of relStats) {
      if (!confusableByTech.has(rel.techniqueId)) confusableByTech.set(rel.techniqueId, new Set())
      if (!confusableByTech.has(rel.relatedTechniqueId)) confusableByTech.set(rel.relatedTechniqueId, new Set())
      confusableByTech.get(rel.techniqueId)!.add(rel.relatedTechniqueId)
      confusableByTech.get(rel.relatedTechniqueId)!.add(rel.techniqueId)
    }

    const activeDtos = allRows.filter(r => r.status === 'ACTIVE').map(publicTechnique)
    const toProposalItem = (row: typeof allRows[number]) => {
      const demo = row.demoAssetId ? demos.get(row.demoAssetId) ?? null : null
      const dto = { ...publicTechnique(row), demoAssetId: demo?.id ?? null }
      return {
        technique: dto,
        proposedByName: row.proposedBy ? userNames.get(row.proposedBy) ?? null : null,
        demoAsset: demo,
        declineReason: reasons.get(row.id) ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        similarMatches: row.status === 'PROPOSED'
          ? findSimilarTechniquesInList(activeDtos, {
              query: row.nameZh, nameEn: row.nameEn, domainId: row.domainId, excludeId: row.id, limit: 3,
            })
          : [],
      }
    }

    const pendingProposals = allRows.filter(r => r.status === 'PROPOSED').map(toProposalItem)
    const resolvedProposals = allRows
      .filter(r => r.proposedBy !== null && r.status !== 'PROPOSED')
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, 40)
      .map(toProposalItem)

    const managedTechniques = allRows
      .filter(r => r.status === 'ACTIVE' || r.status === 'DEPRECATED')
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
      .map(row => {
        const demo = row.demoAssetId ? demos.get(row.demoAssetId) ?? null : null
        const stat = statsByTech.get(row.id)
        return {
          technique: { ...publicTechnique(row), demoAssetId: demo?.id ?? null },
          confirmedAssetCount: stat?.confirmedAssets ?? 0,
          annotationCount: stat?.total ?? 0,
          confusableCount: confusableByTech.get(row.id)?.size ?? 0,
          demoAsset: demo,
          updatedAt: row.updatedAt.toISOString(),
        }
      })

    const activeItems = managedTechniques.filter(item => item.technique.status === 'ACTIVE')
    return TaxonomyCurationWorkspaceResponseSchema.parse({
      health: {
        pendingCount: pendingProposals.length,
        activeCount: activeItems.length,
        deprecatedCount: managedTechniques.length - activeItems.length,
        promotedDemoCount: activeItems.filter(item => Boolean(item.demoAsset)).length,
        aliasCount: activeItems.reduce((sum, item) => sum + item.technique.aliasesZh.length + item.technique.aliasesEn.length, 0),
        zeroAssetActiveCount: activeItems.filter(item => item.confirmedAssetCount === 0).length,
      },
      pendingProposals,
      resolvedProposals,
      techniques: managedTechniques,
    })
  })
}

export async function listMyProposals(db: GlimDbOrTx, actor: ActorContext): Promise<MyProposalsResponse> {
  return db.transaction(async tx => {
    await requireWriter(tx, actor, false)
    const rows = await tx.select().from(techniques)
      .where(and(eq(techniques.proposedBy, actor.userId), isNotNull(techniques.proposedBy)))
      .orderBy(desc(techniques.createdAt), desc(techniques.id))
      .limit(50)
    const mergedTargetIds = [...new Set(rows.map(r => r.mergedIntoId).filter((id): id is string => Boolean(id)))]
    const [targets, reasons] = await Promise.all([
      mergedTargetIds.length
        ? tx.select({ id: techniques.id, code: techniques.code, nameZh: techniques.nameZh, nameEn: techniques.nameEn })
            .from(techniques).where(inArray(techniques.id, mergedTargetIds))
        : Promise.resolve([]),
      declineReasonMap(tx, rows.filter(r => r.status === 'DEPRECATED').map(r => r.id)),
    ])
    const targetById = new Map(targets.map(t => [t.id, t]))
    return MyProposalsResponseSchema.parse({
      items: rows.map(row => {
        const target = row.mergedIntoId ? targetById.get(row.mergedIntoId) : undefined
        return {
          technique: publicTechnique(row),
          declineReason: reasons.get(row.id) ?? null,
          mergedIntoCode: target?.code ?? null,
          mergedIntoNameZh: target?.nameZh ?? null,
          mergedIntoNameEn: target?.nameEn ?? null,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        }
      }),
    })
  })
}
