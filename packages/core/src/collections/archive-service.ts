import {
  ArchiveAssetRequestSchema, AssetDtoSchema, AssetTombstoneDtoSchema,
  type ActorContext, type AssetDto, type AssetTombstoneDto, type CitationDto, type PolicyCapabilities,
} from '@glim/contracts'
import { annotations, assets, domainEvents, spaces, type GlimDbOrTx } from '@glim/db'
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { auditService } from '../audit/index.js'
import { buildReadableAssetsWhere, policyService } from '../policy/index.js'
import { publicSource, ReferenceServiceError, renderAssetMarkdownSpec, type AnnotationWithTechnique } from '../prompts/index.js'
import { confirmedTechniques } from '../prompts/prompt-compiler.js'
import { listAssetCitations } from './citations-service.js'

type Asset = typeof assets.$inferSelect
export type SameTechniqueClip = Pick<AssetDto, 'id' | 'code' | 'title' | 'mediaType' | 'currentVersion'>
  & { techniqueId: string; startMs: number | null; endMs: number | null }

export type AssetDetailResult =
  | { kind: 'not_found' }
  | { kind: 'tombstone'; tombstone: AssetTombstoneDto }
  | { kind: 'asset'; asset: AssetDto; markdownSpec: string | null; annotationsWithTechniques: AnnotationWithTechnique[]
      sameTechniqueClips: SameTechniqueClip[]; citations: CitationDto[]; capabilities: PolicyCapabilities }

function tombstone(asset: Asset): AssetTombstoneDto {
  return AssetTombstoneDtoSchema.parse({
    id: asset.id, code: asset.code, status: asset.status,
    archivedAt: asset.archivedAt?.toISOString(), archiveReason: asset.archiveReason,
  })
}

async function similar(db: GlimDbOrTx, actor: ActorContext, assetId: string, ids: string[]): Promise<SameTechniqueClip[]> {
  if (!ids.length) return []
  return db.select({
    id: assets.id, code: assets.code, title: assets.title, mediaType: assets.mediaType, currentVersion: assets.currentVersion,
    techniqueId: annotations.techniqueId, startMs: annotations.startMs, endMs: annotations.endMs,
  }).from(assets).innerJoin(annotations, eq(annotations.assetId, assets.id))
    .where(and(buildReadableAssetsWhere(actor), eq(assets.spaceType, 'TEAM_PUBLIC'), ne(assets.id, assetId),
      eq(annotations.state, 'CONFIRMED'), isNull(annotations.rejectedAt), inArray(annotations.techniqueId, ids)))
    .orderBy(desc(assets.citationCount), desc(assets.createdAt), annotations.id).limit(8)
}

export async function getAssetDetailOrTombstone(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  options: { appOrigin?: string } = {}): Promise<AssetDetailResult> {
  if (!AssetDtoSchema.shape.id.safeParse(assetId).success) return { kind: 'not_found' }
  return db.transaction(async tx => {
    const [row] = await tx.select({ asset: assets, embargo: spaces.embargoUntil }).from(assets)
      .leftJoin(spaces, eq(assets.spaceId, spaces.id)).where(eq(assets.id, assetId)).for('share', { of: assets })
    if (!row) return { kind: 'not_found' }
    const a = row.asset
    const decision = policyService.evaluateAsset(actor, { ...a, spaceEmbargoUntil: row.embargo?.toISOString() ?? null })
    if (actor.type === 'web' && a.status === 'ARCHIVED' && decision.canViewTombstone) {
      return { kind: 'tombstone', tombstone: tombstone(a) }
    }
    if (!decision.capabilities.canView) return { kind: 'not_found' }
    // get_asset is a catalog operation. Inbox grants only cover the dedicated draft tools.
    if (actor.type === 'mcp' && decision.effectiveSpaceType !== 'TEAM_PUBLIC') return { kind: 'not_found' }
    const joined = await confirmedTechniques(tx, [a.id])
    const asset = AssetDtoSchema.strip().parse({
      ...a, spaceType: actor.type === 'mcp' ? decision.effectiveSpaceType : a.spaceType,
      sourceUrl: publicSource(a.sourceUrl),
      createdAt: a.createdAt.toISOString(), updatedAt: a.updatedAt.toISOString(),
      annotations: joined.map(row => row.annotation),
    })
    return {
      kind: 'asset', asset, annotationsWithTechniques: joined, capabilities: decision.capabilities,
      markdownSpec: decision.capabilities.canExportPrompt ? renderAssetMarkdownSpec({
        asset: { ...asset, spaceType: decision.effectiveSpaceType },
        annotationsWithTechniques: joined, appOrigin: options.appOrigin ?? '',
      }) : null,
      sameTechniqueClips: await similar(tx, actor, a.id, joined.map(row => row.technique.id)),
      citations: await listAssetCitations(tx, actor, a.id),
    }
  })
}

export async function archiveAsset(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  rawInput: unknown, requestId: string): Promise<AssetTombstoneDto> {
  const { reason } = ArchiveAssetRequestSchema.parse(rawInput)
  const id = AssetDtoSchema.shape.id.parse(assetId)
  return db.transaction(async tx => {
    const [row] = await tx.select({ asset: assets, embargo: spaces.embargoUntil }).from(assets)
      .leftJoin(spaces, eq(assets.spaceId, spaces.id)).where(eq(assets.id, id)).for('update', { of: assets })
    if (!row) throw new ReferenceServiceError('NOT_FOUND')
    const { capabilities } = policyService.evaluateAsset(actor, {
      ...row.asset, spaceEmbargoUntil: row.embargo?.toISOString() ?? null,
    })
    if (!capabilities.canArchive) throw new ReferenceServiceError(capabilities.canView ? 'FORBIDDEN' : 'NOT_FOUND')
    const [updated] = await tx.update(assets).set({
      status: 'ARCHIVED', archivedAt: sql`now()`, updatedAt: sql`now()`, archivedBy: actor.userId, archiveReason: reason,
    }).where(eq(assets.id, id)).returning()
    if (!updated) throw new ReferenceServiceError('NOT_FOUND')
    await tx.insert(domainEvents).values({ type: 'ASSET_ARCHIVED', resourceId: id })
    await auditService.record(tx, {
      requestId, actorType: actor.type, actorUserId: actor.userId, action: 'ASSET_ARCHIVE',
      outcome: 'SUCCESS', resourceType: 'ASSET', resourceId: id,
    })
    return tombstone(updated)
  })
}
