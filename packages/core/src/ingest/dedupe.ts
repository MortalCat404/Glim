import { AssetDtoSchema, type ActorContext, type DuplicateMatchDto, type ErrorCode } from '@glim/contracts'
import { assets, type GlimDbOrTx } from '@glim/db'
import { and, asc, eq, ne, or, sql } from 'drizzle-orm'
import { buildReadableAssetsWhere } from '../policy/index.js'
import { isPublicHttpUrl } from './ssrf.js'

export class IngestError extends Error {
  constructor(readonly code: ErrorCode, readonly status: 400 | 403 | 404 | 409 = 400) {
    super(code)
  }
}

function parseSourceUrl(rawUrl: string) {
  const url = URL.parse(rawUrl)
  if (!url) throw new IngestError('VALIDATION_ERROR')
  if (!isPublicHttpUrl(url, rawUrl)) throw new IngestError('SSRF_BLOCKED', 400)
  return url
}

// Run before the HTTP-only Zod schema so prohibited schemes get the same error as blocked hosts.
export function validateSourceUrlInput(input: unknown): void {
  if (input && typeof input === 'object' && 'sourceUrl' in input && typeof input.sourceUrl === 'string') {
    parseSourceUrl(input.sourceUrl)
  }
}

export function normalizeSourceUrl(rawUrl: string): string {
  const url = parseSourceUrl(rawUrl)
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
