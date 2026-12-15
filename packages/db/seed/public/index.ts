import { and, eq, sql } from 'drizzle-orm'
import {
  annotations, assets, assetVersions, domainEvents, domains, techniqueRelations, techniques, users,
  type GlimDb, type GlimTx,
} from '../../src/index.js'
import { PUBLIC_DOMAINS, PUBLIC_TECHNIQUES, PUBLIC_TECHNIQUE_RELATIONS, seedId, techniqueFor } from './catalog.js'
import { generateMediaDemos } from './media-demos.js'
import { PUBLIC_MOTION_DEMOS } from './motion-demos.js'

export { PUBLIC_DOMAINS, PUBLIC_TECHNIQUES, PUBLIC_TECHNIQUE_RELATIONS } from './catalog.js'
export { PUBLIC_MEDIA_DEMOS, generateMediaDemos } from './media-demos.js'
export { PUBLIC_MOTION_DEMOS } from './motion-demos.js'

export interface SeedOptions {
  withMedia?: boolean
  storageRoot?: string
  ownerUserId?: string
}
export interface SeedReport {
  domains: number
  techniques: number
  relations: number
  motionDemos: number
  mediaDemos: number
}

const words = new Intl.Segmenter('zh-CN', { granularity: 'word' })
// Mirror core/search/tokenizer without a db -> core -> db dependency. Every
// dictionary phrase here is itself an index field, so all are exact hits.
function indexFields(item: typeof PUBLIC_TECHNIQUES[number], extra: string[] = []) {
  const phrases = [item.nameZh, item.nameEn, ...item.aliasesZh, ...item.aliasesEn]
  const tokens = new Set<string>()
  for (const value of [...phrases, item.summaryZh, item.summaryEn, ...extra]) {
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
  const media = options.withMedia
    ? await generateMediaDemos(options.storageRoot ?? process.env.LOCAL_STORAGE_ROOT ?? '')
    : []
  const demos = [...PUBLIC_MOTION_DEMOS, ...media.map(m => m.asset)]
  const primary = new Map<string, string>()
  for (const demo of demos) if (!primary.has(demo.techniqueCode)) primary.set(demo.techniqueCode, demo.id)

  await db.transaction(async tx => {
    // Serialize with other seed runs, cold-start invites and taxonomy code allocation.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.bootstrap.admin'))`)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.technique.code'))`)
    const ownerId = await author(tx, options.ownerUserId)

    // Conflict on our UUID is a replay. A code owned by a different UUID must
    // abort the transaction instead of overwriting a team's existing content.
    const newDomains = await tx.insert(domains).values(PUBLIC_DOMAINS)
      .onConflictDoNothing({ target: domains.id }).returning({ id: domains.id })
    const newAssets = await tx.insert(assets).values(demos.map(({ techniqueCode, ...asset }) => {
      const item = techniqueFor(techniqueCode)
      const sourceDomain = asset.sourceUrl ? new URL(asset.sourceUrl).hostname : null
      const mpId = 'motionParams' in asset && asset.motionParams?.extra?.motionPromptId
        ? String(asset.motionParams.extra.motionPromptId)
        : null
      return {
        ...asset, ownerId, sourceDomain, spaceType: 'TEAM_PUBLIC' as const, processState: 'READY' as const,
        completeness: 90, ...indexFields(item, [
          asset.code, asset.title, asset.whySaved, ...asset.useTags, ...asset.styleTags, sourceDomain ?? '',
          ...(mpId ? [`#${mpId}`, mpId] : []),
        ]),
      }
    })).onConflictDoUpdate({
      target: assets.id,
      set: {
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
        ${assets.title} is distinct from excluded.title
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

    const newVersions = media.length ? await tx.insert(assetVersions)
      .values(media.map(m => ({ ...m.version, createdBy: ownerId })))
      .onConflictDoNothing({ target: assetVersions.id }).returning({ id: assetVersions.id }) : []

    // A media opt-in can follow a catalog-only run. Only fill missing demo
    // links, preserving curated overrides and links from previous media runs.
    const changedTechniques = await tx.insert(techniques).values(PUBLIC_TECHNIQUES.map(item => {
      const { domainSlug, upstreamAttribution, ...fields } = item
      return { ...fields, ...indexFields(item), demoAssetId: primary.get(item.code) ?? null }
    })).onConflictDoUpdate({
      target: techniques.id,
      set: {
        demoAssetId: sql`coalesce(${techniques.demoAssetId}, excluded.demo_asset_id)`,
        searchTokens: sql`excluded.search_tokens`,
        searchVector: sql`excluded.search_vector`,
        updatedAt: sql`now()`,
      },
      setWhere: sql`(${techniques.demoAssetId} is null and excluded.demo_asset_id is not null)
        or ${techniques.searchTokens} is distinct from excluded.search_tokens`,
    }).returning({ id: techniques.id })
    const newRelations = await tx.insert(techniqueRelations).values(PUBLIC_TECHNIQUE_RELATIONS)
      .onConflictDoNothing({ target: [techniqueRelations.techniqueId, techniqueRelations.relatedTechniqueId, techniqueRelations.type] })
      .returning({ id: techniqueRelations.id })
    const newNotes = await tx.insert(annotations).values(demos.map(demo => ({
      id: seedId(`annotation/${demo.code}`), assetId: demo.id, techniqueId: techniqueFor(demo.techniqueCode).id,
      state: 'CONFIRMED' as const, scopeType: 'WHOLE' as const,
      createdBy: ownerId, confirmedBy: ownerId, confirmedAt: sql`now()`,
    }))).onConflictDoNothing({ target: annotations.id }).returning({ id: annotations.id })

    if (newDomains.length || changedTechniques.length || newRelations.length ||
        newAssets.length || newVersions.length || newNotes.length) {
      await tx.insert(domainEvents).values([
        { type: 'TAXONOMY_CHANGED', occurredAt: sql`clock_timestamp()` },
        { type: 'ASSET_CHANGED', occurredAt: sql`clock_timestamp()` },
      ])
    }
  })
  return {
    domains: PUBLIC_DOMAINS.length, techniques: PUBLIC_TECHNIQUES.length,
    relations: PUBLIC_TECHNIQUE_RELATIONS.length, motionDemos: PUBLIC_MOTION_DEMOS.length, mediaDemos: media.length,
  }
}
