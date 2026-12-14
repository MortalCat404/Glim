import {
  CitationDtoSchema, RecordCitationRequestSchema, type ActorContext, type AssetPolicyTarget, type CitationDto,
} from '@glim/contracts'
import { assets, citations, collections, domainEvents, spaces, type GlimDbOrTx } from '@glim/db'
import { and, desc, eq, or, sql } from 'drizzle-orm'
import { auditService } from '../audit/index.js'
import { policyService } from '../policy/index.js'
import { ReferenceServiceError, requireVisibleReference } from '../prompts/prompt-compiler.js'

async function citationTarget(db: GlimDbOrTx, id: string, lock: boolean): Promise<AssetPolicyTarget> {
  const query = db.select({
    id: assets.id, ownerId: assets.ownerId, status: assets.status, spaceType: assets.spaceType,
    spaceId: assets.spaceId, licenseType: assets.licenseType, embargo: spaces.embargoUntil,
  }).from(assets).leftJoin(spaces, eq(assets.spaceId, spaces.id)).where(eq(assets.id, id))
  const [row] = await (lock ? query.for('no key update', { of: assets }) : query)
  if (!row) throw new ReferenceServiceError('NOT_FOUND')
  return { ...row, spaceEmbargoUntil: row.embargo?.toISOString() ?? null }
}

function dto(row: typeof citations.$inferSelect): CitationDto {
  const { id, userId, assetId, collectionId, source, grantId, target, createdAt } = row
  return CitationDtoSchema.parse({ id, assetId, userId, grantId, collectionId, source, target, createdAt: createdAt.toISOString() })
}

export async function recordCitation(db: GlimDbOrTx, actor: ActorContext, rawInput: unknown,
  requestId: string): Promise<CitationDto> {
  const input = RecordCitationRequestSchema.parse(rawInput)
  const grantId = actor.type === 'mcp' ? actor.grantId : null
  return db.transaction(async tx => {
    const asset = await citationTarget(tx, input.assetId, true)
    requireVisibleReference(actor, asset)
    if ((actor.type === 'mcp') !== (input.source === 'MCP_AGENT')) throw new ReferenceServiceError('FORBIDDEN')
    if (asset.licenseType === 'CONFIDENTIAL') throw new ReferenceServiceError('CONFIDENTIAL_BLOCKED')
    const check = policyService.canCiteAsset(actor, asset)
    if (!check.allowed) throw new ReferenceServiceError(check.code === 'ASSET_ARCHIVED' ? 'NOT_FOUND' : check.code)
    if (input.collectionId) {
      const [visible] = await tx.select({ id: collections.id }).from(collections)
        .where(and(eq(collections.id, input.collectionId),
          or(eq(collections.ownerId, actor.userId), eq(collections.isShared, true))))
      if (!visible) throw new ReferenceServiceError('NOT_FOUND')
    }
    const [inserted] = await tx.insert(citations).values({ ...input, userId: actor.userId, grantId })
      .onConflictDoNothing({ target: [citations.userId, citations.idempotencyKey] }).returning()
    if (!inserted) {
      const [existing] = await tx.select().from(citations).where(and(eq(citations.userId, actor.userId),
        eq(citations.idempotencyKey, input.idempotencyKey)))
      // A key cannot retrieve an older reference or impersonate a different grant.
      if (!existing || existing.assetId !== asset.id || existing.grantId !== grantId ||
        existing.source !== input.source || existing.target !== (input.target ?? null) ||
        existing.collectionId !== (input.collectionId?.toLowerCase() ?? null)) {
        throw new ReferenceServiceError('IDEMPOTENCY_CONFLICT')
      }
      return dto(existing)
    }
    await tx.update(assets).set({ citationCount: sql`${assets.citationCount} + 1` }).where(eq(assets.id, asset.id))
    await tx.insert(domainEvents).values({ type: 'CITATION_RECORDED', resourceId: asset.id })
    await auditService.record(tx, {
      action: 'CITATION_RECORD', outcome: 'SUCCESS', requestId, actorType: actor.type, actorUserId: actor.userId,
      grantId, resourceType: 'CITATION', resourceId: inserted.id, details: { assetId: asset.id, source: input.source },
    })
    return dto(inserted)
  })
}

export async function listAssetCitations(db: GlimDbOrTx, actor: ActorContext, assetId: string): Promise<CitationDto[]> {
  const target = await citationTarget(db, CitationDtoSchema.shape.assetId.parse(assetId), false)
  requireVisibleReference(actor, target)
  const rows = await db.select({ citation: citations, visibleCollectionId: collections.id }).from(citations)
    .leftJoin(collections, and(eq(collections.id, citations.collectionId),
      or(eq(collections.ownerId, actor.userId), eq(collections.isShared, true))))
    .where(eq(citations.assetId, assetId)).orderBy(desc(citations.createdAt), desc(citations.id)).limit(20)
  return rows.map(({ citation, visibleCollectionId }) => dto({ ...citation, collectionId: visibleCollectionId }))
}
