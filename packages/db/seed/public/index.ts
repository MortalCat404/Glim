import { and, eq, inArray, ne, notExists, or, sql } from 'drizzle-orm'
import {
  annotations, assets, collectionItems, collections, domainEvents, domains, techniqueRelations,
  techniques, users, type GlimDb, type GlimTx,
} from '../../src/index.js'
import {
  PUBLIC_DOMAINS, PUBLIC_TECHNIQUES, PUBLIC_TECHNIQUE_RELATIONS, RETIRED_PUBLIC_TECHNIQUES,
  retiredTechniqueFor, seedId, techniqueFor,
} from './catalog.js'
import { PUBLIC_COLLECTIONS, RETIRED_PUBLIC_COLLECTION_IDS } from './collections.js'
import { PUBLIC_MOTION_DEMOS } from './motion-demos.js'

export {
  PUBLIC_DOMAINS, PUBLIC_TECHNIQUES, PUBLIC_TECHNIQUE_RELATIONS, RETIRED_PUBLIC_TECHNIQUES,
} from './catalog.js'
export { PUBLIC_COLLECTIONS, RETIRED_PUBLIC_COLLECTION_IDS } from './collections.js'
export { PUBLIC_MOTION_DEMOS } from './motion-demos.js'

export interface SeedOptions {
  ownerUserId?: string
  refreshTechniques?: boolean
}
export interface SeedReport {
  domains: number
  techniques: number
  relations: number
  motionDemos: number
  collections: number
}

const words = new Intl.Segmenter('zh-CN', { granularity: 'word' })
// Mirror core/search/tokenizer without a db -> core -> db dependency. Every
// dictionary phrase here is itself an index field, so all are exact hits.
function indexFields(items: readonly (typeof PUBLIC_TECHNIQUES[number])[], extra: string[] = []) {
  const phrases = items.flatMap(item => [item.nameZh, item.nameEn, ...item.aliasesZh, ...item.aliasesEn])
  const descriptions = items.flatMap(item => [item.summaryZh, item.summaryEn])
  const tokens = new Set<string>()
  for (const value of [...phrases, ...descriptions, ...extra]) {
    const text = value.normalize('NFKC').toLowerCase().trim()
    for (const { segment, isWordLike } of words.segment(text)) {
      if (isWordLike) for (const word of segment.match(/[\p{L}\p{N}]+/gu) ?? []) tokens.add(word)
    }
    for (const run of text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu) ?? []) {
      const chars = Array.from(run)
      for (let i = 1; i < chars.length; i++) tokens.add(chars[i - 1]! + chars[i]!)
    }
    if (phrases.includes(value)) tokens.add(text)
  }
  const searchTokens = [...tokens].join(' ')
  return { searchTokens, searchVector: sql`to_tsvector('simple', ${searchTokens})` }
}

async function author(tx: GlimTx, ownerUserId?: string) {
  if (ownerUserId !== undefined) {
    const [owner] = await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerUserId)).limit(1)
    if (!owner) throw new Error('The specified seed owner does not exist')
    return owner.id
  }
  const [admin] = await tx.select({ id: users.id }).from(users)
    .where(and(eq(users.role, 'ADMIN'), eq(users.status, 'ACTIVE')))
    .orderBy(users.createdAt, users.id).limit(1)
  if (admin) return admin.id

  const id = 'seed-system-curator', email = 'catalog-seed@glim.invalid'
  const [curator] = await tx.select({ id: users.id }).from(users).where(and(
    eq(users.id, id), eq(users.email, email), eq(users.role, 'CURATOR'), eq(users.status, 'DISABLED'),
  )).limit(1)
  if (curator) return curator.id
  const [existing] = await tx.select({ id: users.id }).from(users).limit(1)
  if (existing) throw new Error('No active admin. Specify ownerUserId or activate an admin before seeding.')
  await tx.insert(users).values({
    id, email, name: 'Glim Public Catalog', role: 'CURATOR', status: 'DISABLED', disabledAt: sql`now()`,
  })
  return id
}

export async function seedPublicCatalog(db: GlimDb, options: SeedOptions = {}): Promise<SeedReport> {
  const demos = PUBLIC_MOTION_DEMOS
  const primary = new Map<string, string>()
  for (const demo of demos) {
    if (!demo.primaryDemo) continue
    for (const code of demo.techniqueCodes) {
      if (!primary.has(code)) primary.set(code, demo.id)
    }
  }
  const retiredIds = RETIRED_PUBLIC_TECHNIQUES.map(item => item.id)
  const legacySeedAnnotationIds = PUBLIC_MOTION_DEMOS.map(demo => seedId(`annotation/${demo.code}`))

  await db.transaction(async tx => {
    // Serialize with other seed runs, cold-start invites and taxonomy code allocation.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.bootstrap.admin'))`)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.technique.code'))`)
    const ownerId = await author(tx, options.ownerUserId)

    // Conflict on our UUID is a replay. A code owned by a different UUID must
    // abort the transaction instead of overwriting a team's existing content.
    const newDomains = await tx.insert(domains).values(PUBLIC_DOMAINS)
      .onConflictDoUpdate({
        target: domains.id,
        set: {
          nameZh: sql`excluded.name_zh`,
          nameEn: sql`excluded.name_en`,
          sortOrder: sql`excluded.sort_order`,
        },
        setWhere: sql`${domains.nameZh} is distinct from excluded.name_zh
          or ${domains.nameEn} is distinct from excluded.name_en
          or ${domains.sortOrder} is distinct from excluded.sort_order`,
      }).returning({ id: domains.id })
    const newAssets = await tx.insert(assets).values(demos.map(({
      techniqueCodes, retiredTechniqueCode, primaryDemo: _primaryDemo, ...asset
    }) => {
      const searchSources = [
        ...techniqueCodes.map(techniqueFor),
        ...(retiredTechniqueCode ? [retiredTechniqueFor(retiredTechniqueCode)] : []),
      ]
      const sourceDomain = asset.sourceUrl ? new URL(asset.sourceUrl).hostname : null
      const mpId = 'motionParams' in asset && asset.motionParams?.extra?.motionPromptId
        ? String(asset.motionParams.extra.motionPromptId)
        : null
      return {
        ...asset, ownerId, origin: 'SEED' as const, sourceDomain, spaceType: 'TEAM_PUBLIC' as const,
        processState: 'READY' as const, completeness: 90, ...indexFields(searchSources, [
          asset.code, asset.title, asset.whySaved, ...asset.useTags, ...asset.styleTags, sourceDomain ?? '',
          ...(mpId ? [`#${mpId}`, mpId] : []),
        ]),
      }
    })).onConflictDoUpdate({
      target: assets.id,
      set: {
        origin: sql`excluded.origin`,
        title: sql`excluded.title`,
        whySaved: sql`excluded.why_saved`,
        sourceUrl: sql`excluded.source_url`,
        sourceDomain: sql`excluded.source_domain`,
        licenseType: sql`excluded.license_type`,
        licenseInfo: sql`excluded.license_info`,
        motionKind: sql`excluded.motion_kind`,
        motionCode: sql`excluded.motion_code`,
        motionParams: sql`excluded.motion_params`,
        useTags: sql`excluded.use_tags`,
        styleTags: sql`excluded.style_tags`,
        dominantColors: sql`excluded.dominant_colors`,
        isFeatured: sql`excluded.is_featured`,
        featuredRank: sql`excluded.featured_rank`,
        searchTokens: sql`excluded.search_tokens`,
        searchVector: sql`excluded.search_vector`,
        updatedAt: sql`now()`,
      },
      setWhere: sql`${assets.motionKind} = 'CODE' and excluded.motion_kind = 'CODE' and (
        ${assets.origin} is distinct from excluded.origin
        or ${assets.title} is distinct from excluded.title
        or ${assets.whySaved} is distinct from excluded.why_saved
        or ${assets.sourceUrl} is distinct from excluded.source_url
        or ${assets.licenseType} is distinct from excluded.license_type
        or ${assets.licenseInfo} is distinct from excluded.license_info
        or ${assets.motionCode} is distinct from excluded.motion_code
        or ${assets.motionParams} is distinct from excluded.motion_params
        or ${assets.useTags} is distinct from excluded.use_tags
        or ${assets.styleTags} is distinct from excluded.style_tags
        or ${assets.dominantColors} is distinct from excluded.dominant_colors
        or ${assets.isFeatured} is distinct from excluded.is_featured
        or ${assets.featuredRank} is distinct from excluded.featured_rank
        or ${assets.searchTokens} is distinct from excluded.search_tokens
      )`,
    }).returning({ id: assets.id })

    // Backfill origin='SEED' on any previously seeded official demos.
    const allSeedAssetIds = PUBLIC_MOTION_DEMOS.map(demo => demo.id)
    const backfilledOrigins = allSeedAssetIds.length
      ? await tx.update(assets).set({ origin: 'SEED', updatedAt: sql`now()` })
        .where(and(inArray(assets.id, allSeedAssetIds), ne(assets.origin, 'SEED')))
        .returning({ id: assets.id })
      : []

    // Preserve curated technique overrides unless refreshTechniques is explicitly requested.
    const techniqueSet = options.refreshTechniques
      ? {
          domainId: sql`excluded.domain_id`,
          nameZh: sql`excluded.name_zh`,
          nameEn: sql`excluded.name_en`,
          aliasesZh: sql`excluded.aliases_zh`,
          aliasesEn: sql`excluded.aliases_en`,
          summaryZh: sql`excluded.summary_zh`,
          summaryEn: sql`excluded.summary_en`,
          implementationGuideZh: sql`excluded.implementation_guide_zh`,
          implementationGuideEn: sql`excluded.implementation_guide_en`,
          promptSnippetZh: sql`excluded.prompt_snippet_zh`,
          promptSnippetEn: sql`excluded.prompt_snippet_en`,
          rhythmTags: sql`excluded.rhythm_tags`,
          demoAssetId: sql`coalesce(${techniques.demoAssetId}, excluded.demo_asset_id)`,
          searchTokens: sql`excluded.search_tokens`,
          searchVector: sql`excluded.search_vector`,
          updatedAt: sql`now()`,
        }
      : {
          domainId: sql`excluded.domain_id`,
          demoAssetId: sql`coalesce(${techniques.demoAssetId}, excluded.demo_asset_id)`,
          searchTokens: sql`excluded.search_tokens`,
          searchVector: sql`excluded.search_vector`,
          updatedAt: sql`now()`,
        }
    const techniqueWhere = options.refreshTechniques
      ? sql`${techniques.domainId} is distinct from excluded.domain_id
        or ${techniques.nameZh} is distinct from excluded.name_zh
        or ${techniques.nameEn} is distinct from excluded.name_en
        or ${techniques.aliasesZh} is distinct from excluded.aliases_zh
        or ${techniques.aliasesEn} is distinct from excluded.aliases_en
        or ${techniques.summaryZh} is distinct from excluded.summary_zh
        or ${techniques.summaryEn} is distinct from excluded.summary_en
        or ${techniques.implementationGuideZh} is distinct from excluded.implementation_guide_zh
        or ${techniques.implementationGuideEn} is distinct from excluded.implementation_guide_en
        or ${techniques.promptSnippetZh} is distinct from excluded.prompt_snippet_zh
        or ${techniques.promptSnippetEn} is distinct from excluded.prompt_snippet_en
        or ${techniques.rhythmTags} is distinct from excluded.rhythm_tags
        or (${techniques.demoAssetId} is null and excluded.demo_asset_id is not null)
        or ${techniques.searchTokens} is distinct from excluded.search_tokens`
      : sql`${techniques.domainId} is distinct from excluded.domain_id
        or (${techniques.demoAssetId} is null and excluded.demo_asset_id is not null)
        or ${techniques.searchTokens} is distinct from excluded.search_tokens`
    const changedTechniques = await tx.insert(techniques).values(PUBLIC_TECHNIQUES.map(item => {
      const { domainSlug, upstreamAttribution, ...fields } = item
      return { ...fields, ...indexFields([item]), demoAssetId: primary.get(item.code) ?? null }
    })).onConflictDoUpdate({
      target: techniques.id,
      set: techniqueSet,
      setWhere: techniqueWhere,
    }).returning({ id: techniques.id })

    // Clean up stale seed annotations and retired seed techniques on re-seed without touching user-created annotations.
    const staleNotes = retiredIds.length && legacySeedAnnotationIds.length
      ? await tx.delete(annotations).where(and(
        inArray(annotations.id, legacySeedAnnotationIds),
        inArray(annotations.techniqueId, retiredIds),
      )).returning({ id: annotations.id })
      : []
    const staleRelations = retiredIds.length
      ? await tx.delete(techniqueRelations).where(or(
        inArray(techniqueRelations.techniqueId, retiredIds),
        inArray(techniqueRelations.relatedTechniqueId, retiredIds),
      )).returning({ id: techniqueRelations.id })
      : []
    const removedTechniques = retiredIds.length
      ? await tx.delete(techniques).where(and(
        inArray(techniques.id, retiredIds),
        notExists(tx.select({ one: sql`1` }).from(annotations).where(eq(annotations.techniqueId, techniques.id))),
      )).returning({ id: techniques.id })
      : []
    const deprecatedTechniques = retiredIds.length
      ? await tx.update(techniques).set({ status: 'DEPRECATED', demoAssetId: null, updatedAt: sql`now()` })
        .where(and(inArray(techniques.id, retiredIds), sql`${techniques.status} <> 'DEPRECATED'`))
        .returning({ id: techniques.id })
      : []

    const newRelations = await tx.insert(techniqueRelations).values(PUBLIC_TECHNIQUE_RELATIONS)
      .onConflictDoNothing({ target: [techniqueRelations.techniqueId, techniqueRelations.relatedTechniqueId, techniqueRelations.type] })
      .returning({ id: techniqueRelations.id })
    const desiredNotes = demos.flatMap(demo => demo.techniqueCodes.map((code, index) => ({
      id: index === 0 ? seedId(`annotation/${demo.code}`) : seedId(`annotation/${demo.code}/${code}`),
      assetId: demo.id,
      techniqueId: techniqueFor(code).id,
      state: 'CONFIRMED' as const,
      scopeType: 'WHOLE' as const,
      createdBy: ownerId,
      confirmedBy: ownerId,
      confirmedAt: sql`now()`,
    })))
    const newNotes = desiredNotes.length
      ? await tx.insert(annotations).values(desiredNotes)
        .onConflictDoNothing({ target: annotations.id }).returning({ id: annotations.id })
      : []

    const removedCollections = RETIRED_PUBLIC_COLLECTION_IDS.length
      ? await tx.delete(collections).where(inArray(collections.id, [...RETIRED_PUBLIC_COLLECTION_IDS]))
        .returning({ id: collections.id })
      : []

    const changedCollections = await tx.insert(collections).values(PUBLIC_COLLECTIONS.map(({ slug: _slug, items: _items, ...col }) => ({
      ...col, ownerId,
    }))).onConflictDoUpdate({
      target: collections.id,
      set: {
        name: sql`excluded.name`,
        description: sql`excluded.description`,
        isShared: sql`excluded.is_shared`,
        isPinned: sql`excluded.is_pinned`,
        updatedAt: sql`now()`,
      },
      setWhere: sql`${collections.name} is distinct from excluded.name
        or ${collections.description} is distinct from excluded.description
        or ${collections.isShared} is distinct from excluded.is_shared
        or ${collections.isPinned} is distinct from excluded.is_pinned`,
    }).returning({ id: collections.id })

    const newCollectionItems = await tx.insert(collectionItems).values(
      PUBLIC_COLLECTIONS.flatMap(col => col.items.map(({ assetCode: _code, ...item }) => ({
        ...item, addedBy: ownerId,
      }))),
    ).onConflictDoNothing({ target: [collectionItems.collectionId, collectionItems.assetId] })
      .returning({ id: collectionItems.id })

    const events: { type: 'TAXONOMY_CHANGED' | 'ASSET_CHANGED' | 'COLLECTION_CHANGED'; occurredAt: ReturnType<typeof sql> }[] = []
    if (newDomains.length || changedTechniques.length || removedTechniques.length || deprecatedTechniques.length ||
        staleRelations.length || newRelations.length || newAssets.length || backfilledOrigins.length ||
        staleNotes.length || newNotes.length) {
      events.push(
        { type: 'TAXONOMY_CHANGED', occurredAt: sql`clock_timestamp()` },
        { type: 'ASSET_CHANGED', occurredAt: sql`clock_timestamp()` },
      )
    }
    if (removedCollections.length || changedCollections.length || newCollectionItems.length) {
      events.push({ type: 'COLLECTION_CHANGED', occurredAt: sql`clock_timestamp()` })
    }
    if (events.length) {
      await tx.insert(domainEvents).values(events)
    }
  })
  return {
    domains: PUBLIC_DOMAINS.length, techniques: PUBLIC_TECHNIQUES.length,
    relations: PUBLIC_TECHNIQUE_RELATIONS.length, motionDemos: PUBLIC_MOTION_DEMOS.length,
    collections: PUBLIC_COLLECTIONS.length,
  }
}
