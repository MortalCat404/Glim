import {
  AnnotationDtoSchema, ConfirmAnnotationRequestSchema, CreateAnnotationRequestSchema,
  McpSuggestAnnotationsInputSchema, UpdateAnnotationRequestSchema,
  type ActorContext, type AnnotationDto, type AssetPolicyTarget, type AuditAction,
  type ConfirmAnnotationRequest, type CreateAnnotationRequest, type McpToolInput, type UpdateAnnotationRequest,
} from '@glim/contracts'
import {
  agentGrants, annotations, assets, domainEvents, spaceMembers, spaces, techniques, users,
  type GlimDbOrTx, type GlimTx,
} from '@glim/db'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { auditService } from '../audit/index.js'
import { buildReadableAssetsWhere, policyService } from '../policy/index.js'
import { assetSearchFields } from './asset-search.js'
import { computeCompleteness } from './completeness.js'
import { IngestError } from './dedupe.js'

type Row = typeof annotations.$inferSelect
type Asset = typeof assets.$inferSelect
export type Suggestion = McpToolInput<'suggest_annotations'>['annotations'][number]

// Lock identity before asset, then annotations. Never widen OAuth token scopes to the whole grant.
export async function currentActor(tx: GlimTx, actor: ActorContext): Promise<ActorContext> {
  const [user] = await tx.select({ role: users.role, status: users.status }).from(users)
    .where(eq(users.id, actor.userId)).for('share')
  if (actor.status !== 'ACTIVE' || user?.status !== 'ACTIVE') throw new IngestError('ACCOUNT_DISABLED', 403)
  if (actor.type === 'mcp') {
    const [grant] = await tx.select().from(agentGrants).where(and(eq(agentGrants.id, actor.grantId),
      eq(agentGrants.userId, actor.userId), isNull(agentGrants.revokedAt))).for('share')
    if (!grant || actor.grantRevoked) throw new IngestError('GRANT_REVOKED', 403)
    if (grant.expiresAt && grant.expiresAt.getTime() <= Date.now()) throw new IngestError('GRANT_EXPIRED', 403)
    return { ...actor, role: user.role, scopes: actor.scopes.filter(scope => grant.scopes.includes(scope)) }
  }
  const memberships = await tx.select({ id: spaceMembers.spaceId }).from(spaceMembers)
    .where(eq(spaceMembers.userId, actor.userId)).for('share')
  return { ...actor, role: user.role, projectSpaceIds: memberships.map(m => m.id) }
}

export async function readAsset(tx: GlimTx, actor: ActorContext, assetId: string, write = true):
  Promise<{ asset: Asset; target: AssetPolicyTarget; canEdit: boolean }> {
  const query = tx.select({ asset: assets, embargo: spaces.embargoUntil }).from(assets)
    .leftJoin(spaces, eq(assets.spaceId, spaces.id))
    .where(and(buildReadableAssetsWhere(actor), eq(assets.id, AnnotationDtoSchema.shape.assetId.parse(assetId))))
  const [row] = await query.for(write ? 'update' : 'share', { of: assets })
  if (!row) throw new IngestError('NOT_FOUND', 404)
  const target: AssetPolicyTarget = { ...row.asset, spaceEmbargoUntil: row.embargo?.toISOString() ?? null }
  const { capabilities } = policyService.evaluateAsset(actor, target)
  if (!capabilities.canView) throw new IngestError('NOT_FOUND', 404)
  return { asset: row.asset, target, canEdit: capabilities.canEdit }
}

export async function audit(tx: GlimTx, actor: ActorContext, requestId: string, action: AuditAction, id: string) {
  await auditService.record(tx, {
    requestId, action, actorUserId: actor.userId, actorType: actor.type, outcome: 'SUCCESS',
    grantId: actor.type === 'mcp' ? actor.grantId : null,
    resourceType: action.startsWith('ANNOTATION_') ? 'ANNOTATION' : 'ASSET', resourceId: id,
  })
}

function dto(row: Row): AnnotationDto {
  return AnnotationDtoSchema.strip().parse({
    ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  })
}

export async function activeAnnotations(tx: GlimTx, ids: string[]): Promise<AnnotationDto[]> {
  if (!ids.length) return []
  const rows = await tx.select().from(annotations)
    .where(and(inArray(annotations.assetId, ids), isNull(annotations.rejectedAt)))
    .orderBy(asc(annotations.createdAt), asc(annotations.id))
  return rows.map(dto)
}

export async function listAnnotations(db: GlimDbOrTx, actor: ActorContext, assetId: string): Promise<AnnotationDto[]> {
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    await readAsset(tx, current, assetId, false)
    return activeAnnotations(tx, [assetId])
  })
}

async function verifyTechniques(tx: GlimTx, ids: string[]) {
  const unique = [...new Set(ids)]
  const found = await tx.select({ id: techniques.id }).from(techniques)
    .where(and(inArray(techniques.id, unique), inArray(techniques.status, ['ACTIVE', 'PROPOSED']))).for('share')
  if (found.length !== unique.length) throw new IngestError('VALIDATION_ERROR')
}

function checkRange(asset: Asset, input: Pick<CreateAnnotationRequest, 'endMs'>) {
  if (input.endMs != null && input.endMs > (asset.durationMs ?? 2_147_483_647)) {
    throw new IngestError('VALIDATION_ERROR')
  }
}

async function changed(tx: GlimTx, asset: Asset) {
  const notes = await activeAnnotations(tx, [asset.id])
  const search = await assetSearchFields(tx, asset, notes[0]?.assetId)
  await tx.update(assets).set({ ...search, completeness: computeCompleteness(asset, notes), updatedAt: sql`now()` })
    .where(eq(assets.id, asset.id))
  await tx.insert(domainEvents).values({ type: 'ANNOTATIONS_CHANGED', resourceId: asset.id })
}

// Internal only. Callers hold the parent row lock and choose the state via PolicyService.
export async function insertNotes(tx: GlimTx, actor: ActorContext, asset: Asset,
  inputs: Suggestion[], confirmed: boolean, requestId: string): Promise<AnnotationDto[]> {
  if (!inputs.length) return []
  await verifyTechniques(tx, inputs.map(note => note.techniqueId))
  const rows = await tx.insert(annotations).values(inputs.map(input => {
    checkRange(asset, input)
    return {
      assetId: asset.id, techniqueId: input.techniqueId, scopeType: input.scopeType,
      startMs: input.startMs ?? null, endMs: input.endMs ?? null, region: input.region ?? null,
      motionParams: input.motionParams ?? null, note: input.note ?? null, confidence: input.confidence ?? null,
      state: confirmed ? 'CONFIRMED' as const : 'AI' as const, createdBy: actor.userId,
      confirmedBy: confirmed ? actor.userId : null, confirmedAt: confirmed ? sql`now()` : null,
    }
  })).returning()
  for (const row of rows) await audit(tx, actor, requestId, 'ANNOTATION_CREATE', row.id)
  await changed(tx, asset)
  return rows.map(dto)
}

export async function createAnnotation(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  input: CreateAnnotationRequest, requestId: string): Promise<AnnotationDto> {
  const note = CreateAnnotationRequestSchema.parse(input)
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    const { asset, canEdit } = await readAsset(tx, current, assetId)
    if (current.type !== 'web' || (!canEdit && asset.spaceType !== 'TEAM_PUBLIC')) {
      throw new IngestError('FORBIDDEN', 403)
    }
    return (await insertNotes(tx, current, asset, [note], canEdit, requestId))[0]!
  })
}

export async function suggestAnnotationsForInbox(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  suggestions: Suggestion[], requestId: string): Promise<AnnotationDto[]> {
  const input = McpSuggestAnnotationsInputSchema.parse({ assetId, annotations: suggestions })
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    const { asset, target } = await readAsset(tx, current, assetId)
    const check = policyService.canUseMcpInboxOnAsset(current, target)
    if (!check.allowed) throw new IngestError(check.code, 403)
    return insertNotes(tx, current, asset, input.annotations, false, requestId)
  })
}

type Change = { kind: 'confirm' | 'update'; patch: ConfirmAnnotationRequest } | { kind: 'reject' | 'delete' }

async function changeNote(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  annotationId: string, change: Change, requestId: string): Promise<AnnotationDto> {
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    const { asset, canEdit } = await readAsset(tx, current, assetId)
    if (!canEdit) throw new IngestError('FORBIDDEN', 403)
    const where = and(eq(annotations.id, AnnotationDtoSchema.shape.id.parse(annotationId)),
      eq(annotations.assetId, assetId), isNull(annotations.rejectedAt))
    const [row] = await tx.select().from(annotations).where(where).for('update')
    if (!row) throw new IngestError('NOT_FOUND', 404)
    if (row.state === 'CONFIRMED') {
      if (change.kind === 'confirm' || change.kind === 'reject') throw new IngestError('CONFLICT', 409)
      if ((row.confirmedBy ?? row.createdBy) !== current.userId && !policyService.canEditOtherAnnotations(current)) {
        throw new IngestError('FORBIDDEN', 403)
      }
    }

    let result = row
    if (change.kind === 'delete') {
      await tx.delete(annotations).where(where)
    } else {
      const patch: Partial<typeof annotations.$inferInsert> = {}
      if ('patch' in change) {
        const input = change.patch
        // Replacing a scope also clears the previous geometry in the same statement.
        const geometry = input.scopeType ? { region: null, startMs: null, endMs: null } : {}
        Object.assign(patch, geometry, input)
        const next = { ...row, ...patch }
        checkRange(asset, next)
        if (input.techniqueId || change.kind === 'confirm') await verifyTechniques(tx, [next.techniqueId])
      }
      const [updated] = await tx.update(annotations).set({
        ...patch, updatedAt: sql`now()`,
        ...(change.kind === 'confirm' && { state: 'CONFIRMED', confirmedBy: current.userId, confirmedAt: sql`now()` }),
        ...(change.kind === 'reject' && { rejectedAt: sql`now()` }),
      }).where(where).returning()
      result = updated!
    }
    await audit(tx, current, requestId, change.kind === 'confirm' ? 'ANNOTATION_CONFIRM' : 'ANNOTATION_UPDATE', row.id)
    await changed(tx, asset)
    return dto(result)
  })
}

export function updateAnnotation(db: GlimDbOrTx, actor: ActorContext, assetId: string, annotationId: string,
  patch: UpdateAnnotationRequest, requestId: string): Promise<AnnotationDto> {
  return changeNote(db, actor, assetId, annotationId, {
    kind: 'update', patch: UpdateAnnotationRequestSchema.parse(patch),
  }, requestId)
}

export function confirmAnnotation(db: GlimDbOrTx, actor: ActorContext, assetId: string, annotationId: string,
  patch: ConfirmAnnotationRequest, requestId: string): Promise<AnnotationDto> {
  return changeNote(db, actor, assetId, annotationId, {
    kind: 'confirm', patch: ConfirmAnnotationRequestSchema.parse(patch),
  }, requestId)
}

export async function rejectAnnotation(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  annotationId: string, requestId: string): Promise<void> {
  await changeNote(db, actor, assetId, annotationId, { kind: 'reject' }, requestId)
}

export async function deleteAnnotation(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  annotationId: string, requestId: string): Promise<void> {
  await changeNote(db, actor, assetId, annotationId, { kind: 'delete' }, requestId)
}
