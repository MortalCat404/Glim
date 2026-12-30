import { randomUUID } from 'node:crypto'
import {
  AssetDtoSchema, CreateAnnotationRequestSchema, CreateAssetRequestSchema, hasUiMotionOnlyParams,
  McpListInboxInputSchema, McpSubmitDraftInputSchema, UpdateAssetRequestSchema, type ActorContext,
  type AnnotationDto, type AssetDto, type AssetPolicyTarget, type CompleteUploadResponse,
  type CreateAnnotationRequest, type CreateAssetRequest, type UpdateAssetRequest,
} from '@glim/contracts'
import {
  assets, assetVersions, domainEvents, spaces, uploadSessions, type GlimDbOrTx, type GlimTx,
} from '@glim/db'
import { and, desc, eq, lt, or, sql } from 'drizzle-orm'
import { buildMcpInboxAssetsWhere, buildReadableAssetsWhere, policyService } from '../policy/index.js'
import { publicSource } from '../prompts/markdown-spec.js'
import { activeAnnotations, audit, currentActor, insertNotes, readAsset, type Suggestion } from './annotations-service.js'
import { nextAssetCode } from './asset-code.js'
import { assetSearchFields } from './asset-search.js'
import { computeCompleteness, inferDefaultLicense } from './completeness.js'
import { findVisibleDuplicates, IngestError, normalizeSourceUrl, validateSourceUrlInput } from './dedupe.js'

type Asset = typeof assets.$inferSelect
export type CaptureInput = CreateAssetRequest & { annotations?: Suggestion[] | undefined }
export interface Contribution {
  appendWhySaved?: string | undefined
  annotations?: CreateAnnotationRequest[] | undefined
}
export interface InboxOptions {
  cursor?: string | undefined
  limit?: number | undefined
  includeIncompleteTeam?: boolean | undefined
}
export type InboxItem = AssetDto & { shotsMs?: number[] }
export interface InboxPage { items: InboxItem[]; nextCursor: string | null }

function assetDto(row: Asset, notes: AnnotationDto[]): AssetDto {
  return AssetDtoSchema.strip().parse({
    ...row, sourceUrl: publicSource(row.sourceUrl), annotations: notes, completeness: computeCompleteness(row, notes),
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  })
}

type IndexInput = Parameters<typeof computeCompleteness>[0] & {
  code: string; sourceUrl?: string | null | undefined
}

async function indexFields(tx: GlimTx, input: IndexInput, notes: AnnotationDto[]) {
  const sourceUrl = input.sourceUrl ? normalizeSourceUrl(input.sourceUrl) : null
  const sourceDomain = sourceUrl ? new URL(sourceUrl).hostname : null
  const search = await assetSearchFields(tx, { ...input, sourceDomain }, notes[0]?.assetId)
  return { sourceUrl, sourceDomain, ...search, completeness: computeCompleteness(input, notes) }
}

async function checkDestination(tx: GlimTx, actor: ActorContext, target: AssetPolicyTarget) {
  if ((target.spaceType === 'PROJECT_SPACE') !== Boolean(target.spaceId)) throw new IngestError('VALIDATION_ERROR')
  // Depositing into a project requires membership even if its read embargo has expired.
  if (!policyService.evaluateAsset(actor, { ...target, spaceEmbargoUntil: null }).capabilities.canEdit) {
    throw new IngestError('FORBIDDEN', 403)
  }
  if (target.spaceId) {
    const [space] = await tx.select({ id: spaces.id }).from(spaces)
      .where(and(eq(spaces.id, target.spaceId), eq(spaces.type, 'PROJECT_SPACE'))).for('share')
    if (!space) throw new IngestError('NOT_FOUND', 404)
  }
}

async function assetChanged(tx: GlimTx, actor: ActorContext, assetId: string, requestId: string,
  action: 'ASSET_CREATE' | 'ASSET_UPDATE') {
  await tx.insert(domainEvents).values({ type: 'ASSET_CHANGED', resourceId: assetId })
  await audit(tx, actor, requestId, action, assetId)
}

async function save(tx: GlimTx, actor: ActorContext, asset: Asset, patch: UpdateAssetRequest,
  requestId: string) {
  const next = Object.assign({}, asset, patch)
  const notes = await activeAnnotations(tx, [asset.id])
  const index = await indexFields(tx, next, notes)
  const [row] = await tx.update(assets).set({
    ...patch, ...index, updatedAt: sql`now()`,
  }).where(eq(assets.id, asset.id)).returning()
  await assetChanged(tx, actor, asset.id, requestId, 'ASSET_UPDATE')
  return { row: row!, notes }
}

// Upload completion already checks bytes, creates the immutable version and enqueues the job.
// A session reference can only enrich that exact asset; never create another or trust a temp key.
async function completedUpload(tx: GlimTx, actor: ActorContext, sessionId: string, input: CreateAssetRequest,
  suggestions: Suggestion[], requestId: string) {
  if (actor.type !== 'web') throw new IngestError('FORBIDDEN', 403)
  const [session] = await tx.select({ id: uploadSessions.assetId }).from(uploadSessions).where(and(
    eq(uploadSessions.id, sessionId), eq(uploadSessions.ownerId, actor.userId), eq(uploadSessions.status, 'COMPLETED'),
  ))
  if (!session?.id) throw new IngestError('UPLOAD_SESSION_INVALID')
  const { asset, canEdit } = await readAsset(tx, actor, session.id)
  if (!canEdit || asset.ownerId !== actor.userId) throw new IngestError('FORBIDDEN', 403)
  const { mediaType, motionKind, uploadSessionId: _, ...meta } = input
  if ((mediaType && mediaType !== asset.mediaType) || (motionKind && motionKind !== asset.motionKind)) {
    throw new IngestError('VALIDATION_ERROR')
  }
  const patch = preparePatch(asset, meta)
  await checkDestination(tx, actor, Object.assign({ spaceEmbargoUntil: null }, asset, patch))
  await insertNotes(tx, actor, asset, suggestions, false, requestId)
  return save(tx, actor, asset, patch, requestId)
}

export async function createAsset(db: GlimDbOrTx, actor: ActorContext, input: CaptureInput,
  requestId: string): Promise<CompleteUploadResponse> {
  validateSourceUrlInput(input)
  const { annotations: initial, ...fields } = input
  const data = CreateAssetRequestSchema.parse(fields)
  const suggestions = McpSubmitDraftInputSchema.shape.annotations.parse(initial) ?? []
  const spaceType = actor.type === 'mcp' ? 'PERSONAL_DRAFT' : data.spaceType ?? 'PERSONAL_DRAFT'
  const spaceId = actor.type === 'mcp' ? null : data.spaceId ?? null
  const licenseType = data.licenseType ?? inferDefaultLicense({ spaceType, sourceUrl: data.sourceUrl })
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    const target = { id: randomUUID(), ownerId: current.userId, spaceType, spaceId, licenseType,
      spaceEmbargoUntil: null, status: 'ACTIVE' as const }
    if (current.type === 'mcp') {
      const check = policyService.canSubmitMcpDraft(current, licenseType)
      if (!check.allowed) throw new IngestError(check.code, 403)
    } else {
      await checkDestination(tx, current, target)
    }

    let saved: { row: Asset; notes: AnnotationDto[] }
    if (data.uploadSessionId) {
      saved = await completedUpload(tx, current, data.uploadSessionId, data, suggestions, requestId)
    } else {
      const { motionCode, motionIdea, motionParams, motionKind } = data
      const inline = Boolean(motionCode || motionIdea)
      const mediaType = data.mediaType ?? (inline || motionKind || hasUiMotionOnlyParams(motionParams) ? 'UI_MOTION' : 'IMAGE')
      const processState = (inline || Boolean(data.sourceUrl)) ? 'READY' : 'PENDING'
      const code = await nextAssetCode(tx)
      const index = await indexFields(tx, {
        ...data, code, processState, motionCode: motionCode ?? null, motionIdea: motionIdea ?? null,
      }, [])
      const [row] = await tx.insert(assets).values({
        id: target.id, code, ownerId: current.userId,
        spaceType, spaceId, licenseType, licenseInfo: data.licenseInfo ?? null, mediaType,
        motionKind: motionCode ? 'CODE' : motionIdea ? 'IDEA' : mediaType === 'UI_MOTION' ? 'RECORDING' : null,
        motionCode: motionCode ?? null, motionIdea: motionIdea ?? null, motionParams: motionParams ?? null,
        title: data.title ?? null, whySaved: data.whySaved ?? null,
        useTags: data.useTags ?? [], styleTags: data.styleTags ?? [], processState,
        ...index,
      }).returning()
      const notes = await insertNotes(tx, current, row!, suggestions, false, requestId)
      saved = { row: row!, notes }
      await assetChanged(tx, current, saved.row.id, requestId, 'ASSET_CREATE')
    }
    // Compare the internal URL, including meaningful query parameters, before projecting the DTO.
    const { row, notes } = saved
    const duplicates = await findVisibleDuplicates(tx, current, {
      sourceUrl: row.sourceUrl, sha256: row.sha256, phash: row.phash, excludeAssetId: row.id,
    })
    return { asset: assetDto(row, notes), duplicates }
  })
}

async function saveDto(...args: Parameters<typeof save>): Promise<AssetDto> {
  const { row, notes } = await save(...args)
  return assetDto(row, notes)
}

function preparePatch(asset: Asset, patch: UpdateAssetRequest): UpdateAssetRequest {
  if ((patch.motionCode && asset.motionKind !== 'CODE') || (patch.motionIdea && asset.motionKind !== 'IDEA') ||
      (hasUiMotionOnlyParams(patch.motionParams) && asset.mediaType !== 'UI_MOTION')) throw new IngestError('VALIDATION_ERROR')
  const result = { ...patch }
  if (patch.spaceType && patch.spaceType !== 'PROJECT_SPACE' && patch.spaceId === undefined) result.spaceId = null
  if (patch.spaceType === 'PROJECT_SPACE' && asset.spaceType !== patch.spaceType && !patch.licenseType) {
    result.licenseType = 'CONFIDENTIAL'
  }
  if (patch.sourceUrl && !asset.sourceUrl && !patch.licenseType && !result.licenseType &&
      asset.licenseType === 'INTERNAL_ORIGINAL') {
    result.licenseType = inferDefaultLicense({ sourceUrl: patch.sourceUrl, spaceType: patch.spaceType ?? asset.spaceType })
  }
  return result
}

export async function updateAsset(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  patch: UpdateAssetRequest, requestId: string): Promise<AssetDto> {
  validateSourceUrlInput(patch)
  const data = UpdateAssetRequestSchema.parse(patch)
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    const { asset, target, canEdit } = await readAsset(tx, current, assetId)
    if (!canEdit) throw new IngestError('FORBIDDEN', 403)
    const changes = preparePatch(asset, data)
    if (changes.spaceType || changes.spaceId !== undefined) await checkDestination(tx, current, Object.assign({}, target, changes))
    return saveDto(tx, current, asset, changes, requestId)
  })
}

export async function publishDraft(db: GlimDbOrTx, actor: ActorContext, assetId: string,
  requestId: string): Promise<AssetDto> {
  if (actor.type !== 'web') throw new IngestError('FORBIDDEN', 403)
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    const { asset, canEdit } = await readAsset(tx, current, assetId)
    if (!canEdit || asset.ownerId !== current.userId) throw new IngestError('FORBIDDEN', 403)
    if (asset.spaceType !== 'PERSONAL_DRAFT') throw new IngestError('CONFLICT', 409)
    return saveDto(tx, current, asset, { spaceType: 'TEAM_PUBLIC', spaceId: null }, requestId)
  })
}

export async function mergeContribution(db: GlimDbOrTx, actor: ActorContext, targetAssetId: string,
  input: Contribution, requestId: string): Promise<AssetDto> {
  if (actor.type !== 'web') throw new IngestError('FORBIDDEN', 403)
  const reason = input.appendWhySaved?.trim()
  const notes = CreateAnnotationRequestSchema.array().parse(input.annotations ?? [])
  if (!reason && !notes.length) throw new IngestError('VALIDATION_ERROR')
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    const { asset, canEdit } = await readAsset(tx, current, targetAssetId)
    if (asset.spaceType !== 'TEAM_PUBLIC') throw new IngestError('FORBIDDEN', 403)
    await insertNotes(tx, current, asset, notes, canEdit, requestId)
    const patch = reason ? { whySaved: [asset.whySaved, reason].filter(Boolean).join('\n') } : {}
    return saveDto(tx, current, asset, patch, requestId)
  })
}

function shots(manifest: unknown): number[] {
  if (!manifest || typeof manifest !== 'object') return []
  const raw = 'shotBoundariesMs' in manifest ? manifest.shotBoundariesMs : 'shotsMs' in manifest ? manifest.shotsMs : []
  if (!Array.isArray(raw)) return []
  return raw.filter((n): n is number => Number.isSafeInteger(n) && n >= 0)
}

// Use PostgreSQL's full timestamp precision. JS Date truncates microseconds and can skip rows.
const cursorTime = sql<string>`to_char(${assets.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

function pageBoundary(cursor: string) {
  const [time, id, ...rest] = cursor.split('|')
  if (rest.length) throw new IngestError('VALIDATION_ERROR')
  const shape = AssetDtoSchema.shape
  return sql`(${assets.createdAt}, ${assets.id}) < (${shape.createdAt.parse(time)}::timestamptz, ${shape.id.parse(id)}::uuid)`
}

export async function listInbox(db: GlimDbOrTx, actor: ActorContext, options: InboxOptions = {}): Promise<InboxPage> {
  const { includeIncompleteTeam, ...page } = options
  const { cursor, limit = 30 } = McpListInboxInputSchema.parse(page)
  return db.transaction(async tx => {
    const current = await currentActor(tx, actor)
    const scope = current.type === 'mcp' ? buildMcpInboxAssetsWhere(current) : and(
      buildReadableAssetsWhere(current), eq(assets.ownerId, current.userId),
      or(eq(assets.spaceType, 'PERSONAL_DRAFT'), includeIncompleteTeam
        ? and(eq(assets.spaceType, 'TEAM_PUBLIC'), lt(assets.completeness, 100)) : undefined),
    )
    const rows = await tx.select({
      asset: assets, time: cursorTime, manifest: assetVersions.derivativesManifest,
    }).from(assets).leftJoin(assetVersions, and(eq(assetVersions.assetId, assets.id),
      eq(assetVersions.version, assets.currentVersion)))
      .where(and(scope, cursor ? pageBoundary(cursor) : undefined))
      .orderBy(desc(assets.createdAt), desc(assets.id)).limit(limit + 1).for('share', { of: assets })
    const selected = rows.slice(0, limit)
    const last = selected.at(-1)
    const notes = await activeAnnotations(tx, selected.map(r => r.asset.id))
    const items = selected.map(({ asset, manifest }) => {
      const dto = assetDto(asset, notes.filter(n => n.assetId === asset.id))
      // MCP has a strict, frozen AssetDto output. Never expose the storage manifest.
      return current.type === 'mcp' ? dto : { ...dto, shotsMs: shots(manifest) }
    })
    return { items, nextCursor: last && rows.length > limit ? `${last.time}|${last.asset.id}` : null }
  })
}
