// Local development & testing fixtures ONLY — never imported by the official public seed pack.
// Inserts Glim's 23 procedural original fixtures (2 UI_MOTION + 21 IMAGE/VIDEO) with origin='TEAM'.
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { annotations, assets, assetVersions, domainEvents, users, type GlimDb, type GlimTx } from '../../src/index.js'
import { PUBLIC_TECHNIQUES, retiredTechniqueFor, seedId, techniqueFor } from '../public/catalog.js'
import { generateLocalTestMediaDemos, LOCAL_TEST_MEDIA_DEMOS } from './media-fixtures.js'
import { LOCAL_TEST_MOTION_DEMOS } from './motion-fixtures.js'

export { generateLocalTestMediaDemos, LOCAL_TEST_MEDIA_DEMOS } from './media-fixtures.js'
export { LOCAL_TEST_MOTION_DEMOS } from './motion-fixtures.js'

export interface LocalTestSeedOptions {
  withMedia?: boolean
  storageRoot?: string
  ownerUserId?: string
}

export interface LocalTestSeedReport {
  motionFixtures: number
  mediaFixtures: number
  reclassifiedMedia: number
}

const words = new Intl.Segmenter('zh-CN', { granularity: 'word' })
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

async function resolveOwner(tx: GlimTx, ownerUserId?: string) {
  if (ownerUserId !== undefined) {
    const [owner] = await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerUserId)).limit(1)
    if (!owner) throw new Error('The specified local fixture owner does not exist')
    return owner.id
  }
  const [admin] = await tx.select({ id: users.id }).from(users)
    .where(and(eq(users.role, 'ADMIN'), eq(users.status, 'ACTIVE')))
    .orderBy(users.createdAt, users.id).limit(1)
  if (!admin) throw new Error('No active admin. Bootstrap an admin or pass ownerUserId before seeding local test fixtures.')
  return admin.id
}

export async function seedLocalTestFixtures(db: GlimDb, options: LocalTestSeedOptions = {}): Promise<LocalTestSeedReport> {
  const media = options.withMedia
    ? await generateLocalTestMediaDemos(options.storageRoot ?? process.env.LOCAL_STORAGE_ROOT ?? '')
    : []
  const demos = [...LOCAL_TEST_MOTION_DEMOS, ...media.map(m => m.asset)]

  let reclassifiedMedia = 0
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.bootstrap.admin'))`)
    const ownerId = await resolveOwner(tx, options.ownerUserId)

    const upsertedAssets = await tx.insert(assets).values(demos.map(({
      techniqueCodes, retiredTechniqueCode, primaryDemo: _primaryDemo, ...asset
    }) => {
      const searchSources = [
        ...techniqueCodes.map(techniqueFor),
        ...(retiredTechniqueCode ? [retiredTechniqueFor(retiredTechniqueCode)] : []),
      ]
      return {
        ...asset,
        ownerId,
        origin: 'TEAM' as const,
        sourceDomain: null,
        spaceType: 'TEAM_PUBLIC' as const,
        processState: 'READY' as const,
        completeness: 90,
        isFeatured: false,
        featuredRank: null,
        ...indexFields(searchSources, [asset.code, asset.title, asset.whySaved, ...asset.useTags, ...asset.styleTags]),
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
      setWhere: sql`${assets.origin} is distinct from excluded.origin
        or ${assets.title} is distinct from excluded.title
        or ${assets.whySaved} is distinct from excluded.why_saved
        or ${assets.licenseType} is distinct from excluded.license_type
        or ${assets.licenseInfo} is distinct from excluded.license_info
        or ${assets.motionCode} is distinct from excluded.motion_code
        or ${assets.motionParams} is distinct from excluded.motion_params
        or ${assets.useTags} is distinct from excluded.use_tags
        or ${assets.styleTags} is distinct from excluded.style_tags
        or ${assets.dominantColors} is distinct from excluded.dominant_colors
        or ${assets.isFeatured} is distinct from excluded.is_featured
        or ${assets.featuredRank} is distinct from excluded.featured_rank
        or ${assets.searchTokens} is distinct from excluded.search_tokens`,
    }).returning({ id: assets.id })

    // If local media fixtures were previously seeded under origin='SEED', reclassify them to TEAM
    // even on motion-only runs so existing local test media files remain intact without a SEED badge.
    const mediaIds = LOCAL_TEST_MEDIA_DEMOS.map(item => item.id)
    const downgradedMedia = !options.withMedia && mediaIds.length
      ? await tx.update(assets).set({
          origin: 'TEAM',
          licenseInfo: 'Glim Local Test Fixture · Apache-2.0',
          isFeatured: false,
          featuredRank: null,
          updatedAt: sql`now()`,
        }).where(and(
          inArray(assets.id, mediaIds),
          or(
            sql`${assets.origin} is distinct from 'TEAM'`,
            sql`${assets.licenseInfo} is distinct from 'Glim Local Test Fixture · Apache-2.0'`,
            sql`${assets.isFeatured} is distinct from false`,
            sql`${assets.featuredRank} is not null`,
          ),
        )).returning({ id: assets.id })
      : []
    reclassifiedMedia = downgradedMedia.length

    const newVersions = media.length
      ? await tx.insert(assetVersions).values(media.map(m => ({ ...m.version, createdBy: ownerId })))
          .onConflictDoNothing({ target: assetVersions.id }).returning({ id: assetVersions.id })
      : []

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

    if (upsertedAssets.length || downgradedMedia.length || newVersions.length || newNotes.length) {
      await tx.insert(domainEvents).values({ type: 'ASSET_CHANGED', occurredAt: sql`clock_timestamp()` })
    }
  })

  return {
    motionFixtures: LOCAL_TEST_MOTION_DEMOS.length,
    mediaFixtures: media.length,
    reclassifiedMedia,
  }
}
