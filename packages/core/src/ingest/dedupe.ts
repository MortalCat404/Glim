import { AssetDtoSchema, type ActorContext, type DuplicateMatchDto, type ErrorCode } from '@glim/contracts'
import { assets, type GlimDbOrTx } from '@glim/db'
import { and, asc, eq, ne, or, sql } from 'drizzle-orm'
import { buildReadableAssetsWhere } from '../policy/index.js'

export class IngestError extends Error {
  constructor(readonly code: ErrorCode, readonly status: 400 | 403 | 404 | 409 = 400) {
    super(code)
  }
}

export function normalizeSourceUrl(rawUrl: string): string {
  const url = URL.parse(rawUrl)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new IngestError('VALIDATION_ERROR')
  }
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  return url.origin + url.pathname.replace(/\/+$/, '') + url.search
}

export interface DuplicateCriteria {
  sha256?: string | null | undefined
  phash?: string | null | undefined
  sourceUrl?: string | null | undefined
  excludeAssetId?: string | undefined
}

export async function findVisibleDuplicates(db: GlimDbOrTx, actor: ActorContext,
  criteria: DuplicateCriteria): Promise<DuplicateMatchDto[]> {
  const shape = AssetDtoSchema.shape
  const sha = shape.sha256.parse(criteria.sha256 ?? null)?.toLowerCase()
  const phash = shape.phash.parse(criteria.phash ?? null)
  const url = criteria.sourceUrl == null ? null : normalizeSourceUrl(criteria.sourceUrl)
  const exclude = shape.id.optional().parse(criteria.excludeAssetId)
  if (!sha && !phash && !url) return []

  const distance = phash
    ? sql<number | null>`bit_count(${assets.phash} # ${phash}::bit(64))::int`
    : sql<null>`null`
  // Preserve the original URL for attribution. Older uploads may have no source_domain
  // or carry arbitrary tracking strings, so canonicalize visible candidates on both sides.
  const matches = await db.select({
    assetId: assets.id, code: assets.code, sha256: assets.sha256, sourceUrl: assets.sourceUrl, distance,
  }).from(assets).where(and(
    buildReadableAssetsWhere(actor),
    exclude ? ne(assets.id, exclude) : undefined,
    or(
      sha ? sql`lower(${assets.sha256}) = ${sha}` : undefined,
      phash ? sql`${distance} <= 6` : undefined,
      url ? or(eq(assets.sourceUrl, url), eq(assets.sourceDomain, new URL(url).hostname),
        sql`(${assets.sourceDomain} is null and ${assets.sourceUrl} is not null)`) : undefined,
    ),
  )).orderBy(asc(assets.id))

  const result: DuplicateMatchDto[] = []
  for (const { assetId, code, sha256, sourceUrl, distance } of matches) {
    if (sha && sha256?.toLowerCase() === sha) {
      result.push({ assetId, code, matchType: 'SHA256', hammingDistance: null })
    }
    if (url && sourceUrl) {
      let candidate
      try { candidate = normalizeSourceUrl(sourceUrl) } catch { /* Ignore malformed legacy URLs. */ }
      if (candidate === url) result.push({ assetId, code, matchType: 'SOURCE_URL', hammingDistance: null })
    }
    if (distance != null && distance <= 6) {
      result.push({ assetId, code, matchType: 'PHASH', hammingDistance: distance })
    }
  }
  return result
}
