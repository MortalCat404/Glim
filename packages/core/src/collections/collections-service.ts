import { randomUUID } from 'node:crypto'
import {
  AddCollectionItemRequestSchema, CollectionDtoSchema, CreateCollectionRequestSchema,
  SharePickQuerySchema, UpdateCollectionRequestSchema, type ActorContext, type AssetDto,
  type CollectionDto, type CollectionItemDto, type SharePickResolution, type WebActorContext,
} from '@glim/contracts'
import { assets, collectionItems, collections, domainEvents, type GlimDbOrTx, type GlimTx } from '@glim/db'
import { and, count, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { auditService } from '../audit/index.js'
import { buildReadableAssetsWhere } from '../policy/index.js'
import { ReferenceServiceError } from '../prompts/index.js'

type Collection = typeof collections.$inferSelect
type Item = typeof collectionItems.$inferSelect
export interface CollectionDetail {
  collection: CollectionDto
  items: (CollectionItemDto & { asset: Pick<AssetDto, 'id' | 'code' | 'title' | 'mediaType' | 'licenseType' | 'currentVersion'> })[]
}

export async function resolveSharePick(db: GlimDbOrTx, actor: ActorContext, rawPickQuery: unknown): Promise<SharePickResolution> {
  const codes = SharePickQuerySchema.parse(rawPickQuery).pick.split(',')
  const matches = await db.select({ assetId: assets.id, code: assets.code }).from(assets)
    .where(and(buildReadableAssetsWhere(actor), inArray(assets.code, codes)))
  const byCode = new Map(matches.map(row => [row.code, row]))
  const items = codes.flatMap(code => byCode.get(code) ?? [])
  return { items, filteredCount: codes.length - items.length }
}

function web(actor: ActorContext): asserts actor is WebActorContext {
  if (actor.type !== 'web' || actor.status !== 'ACTIVE') throw new ReferenceServiceError('FORBIDDEN')
}

function visible(actor: WebActorContext) {
  return or(eq(collections.ownerId, actor.userId), eq(collections.isShared, true))
}

function collectionDto(row: Collection, itemCount: number): CollectionDto {
  return CollectionDtoSchema.strip().parse({
    ...row, itemCount, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  })
}

function itemDto(row: Item): CollectionItemDto {
  return { ...row, createdAt: row.createdAt.toISOString() }
}

async function owned(tx: GlimTx, actor: WebActorContext, id: string) {
  const [row] = await tx.select().from(collections).where(and(eq(collections.ownerId, actor.userId),
    eq(collections.id, CollectionDtoSchema.shape.id.parse(id)))).for('update')
  if (!row) throw new ReferenceServiceError('NOT_FOUND')
  return row
}

async function changed(tx: GlimTx, actor: WebActorContext, id: string, requestId: string) {
  await tx.insert(domainEvents).values({ type: 'COLLECTION_CHANGED', resourceId: id })
  await auditService.record(tx, {
    requestId, actorUserId: actor.userId, actorType: actor.type, outcome: 'SUCCESS',
    resourceType: 'COLLECTION', resourceId: id, action: 'COLLECTION_UPDATE',
  })
}

export async function listCollections(db: GlimDbOrTx, actor: ActorContext, assetId?: string): Promise<CollectionDto[]> {
  web(actor)
  // Count joined, readable assets only, including for empty shared collections.
  const contains = assetId && db.select({ id: collectionItems.collectionId }).from(collectionItems)
    .innerJoin(assets, eq(assets.id, collectionItems.assetId)).where(and(buildReadableAssetsWhere(actor),
      eq(assets.id, AddCollectionItemRequestSchema.shape.assetId.parse(assetId))))
  const rows = await db.select({ collection: collections, itemCount: count(assets.id) }).from(collections)
    .leftJoin(collectionItems, eq(collectionItems.collectionId, collections.id))
    .leftJoin(assets, and(eq(assets.id, collectionItems.assetId), buildReadableAssetsWhere(actor)))
    .where(and(visible(actor), contains ? inArray(collections.id, contains) : undefined))
    .groupBy(collections.id).orderBy(desc(collections.isFavorite), desc(collections.isPinned), desc(collections.updatedAt), collections.id)
  return rows.map(row => collectionDto(row.collection, row.itemCount))
}

export async function getCollectionDetail(db: GlimDbOrTx, actor: ActorContext, id: string): Promise<CollectionDetail> {
  web(actor)
  return db.transaction(async tx => {
    const [row] = await tx.select().from(collections)
      .where(and(visible(actor), eq(collections.id, CollectionDtoSchema.shape.id.parse(id)))).for('share')
    if (!row) throw new ReferenceServiceError('NOT_FOUND')
    const rows = await tx.select({ item: collectionItems, asset: {
      id: assets.id, code: assets.code, title: assets.title, mediaType: assets.mediaType,
      licenseType: assets.licenseType, currentVersion: assets.currentVersion,
    } }).from(collectionItems).innerJoin(assets, eq(collectionItems.assetId, assets.id))
      .where(and(eq(collectionItems.collectionId, id), buildReadableAssetsWhere(actor)))
      .orderBy(collectionItems.sortOrder, collectionItems.createdAt, collectionItems.id)
    return {
      collection: collectionDto(row, rows.length),
      items: rows.map(({ item, asset }, index) => ({
        ...itemDto(item), sortOrder: actor.userId === row.ownerId ? item.sortOrder : index, asset,
      })),
    }
  })
}

export async function createCollection(db: GlimDbOrTx, actor: ActorContext, rawInput: unknown,
  requestId: string = randomUUID()): Promise<CollectionDto> {
  web(actor)
  const input = CreateCollectionRequestSchema.parse(rawInput)
  return db.transaction(async tx => {
    const [row] = await tx.insert(collections).values({ ...input, ownerId: actor.userId }).returning()
    if (!row) throw new ReferenceServiceError('CONFLICT')
    await changed(tx, actor, row.id, requestId)
    return collectionDto(row, 0)
  })
}

export async function updateCollection(db: GlimDbOrTx, actor: ActorContext, id: string, rawInput: unknown,
  requestId: string = randomUUID()): Promise<CollectionDto> {
  web(actor)
  const input = UpdateCollectionRequestSchema.parse(rawInput)
  return db.transaction(async tx => {
    const current = await owned(tx, actor, id)
    if (current.isFavorite) throw new ReferenceServiceError('FORBIDDEN')
    const [row] = await tx.update(collections).set({ ...input, updatedAt: sql`now()` })
      .where(eq(collections.id, id)).returning()
    if (!row) throw new ReferenceServiceError('NOT_FOUND')
    const [total] = await tx.select({ n: count() }).from(collectionItems).innerJoin(assets, eq(assets.id, collectionItems.assetId))
      .where(and(eq(collectionItems.collectionId, id), buildReadableAssetsWhere(actor)))
    await changed(tx, actor, id, requestId)
    return collectionDto(row, total?.n ?? 0)
  })
}

export async function deleteCollection(db: GlimDbOrTx, actor: ActorContext, id: string, requestId: string = randomUUID()) {
  web(actor)
  await db.transaction(async tx => {
    if ((await owned(tx, actor, id)).isFavorite) throw new ReferenceServiceError('FORBIDDEN')
    await tx.delete(collections).where(eq(collections.id, id))
    await changed(tx, actor, id, requestId)
  })
}

async function requireReadable(tx: GlimTx, actor: WebActorContext, assetId: string) {
  const [asset] = await tx.select({ id: assets.id }).from(assets)
    .where(and(eq(assets.id, assetId), buildReadableAssetsWhere(actor))).for('share')
  if (!asset) throw new ReferenceServiceError('NOT_FOUND')
}

async function itemsChanged(tx: GlimTx, actor: WebActorContext, id: string, requestId: string) {
  await tx.update(collections).set({ updatedAt: sql`now()` }).where(eq(collections.id, id))
  await changed(tx, actor, id, requestId)
}

export async function addCollectionItem(db: GlimDbOrTx, actor: ActorContext, id: string, rawInput: unknown,
  requestId: string = randomUUID()): Promise<CollectionItemDto> {
  web(actor)
  const input = AddCollectionItemRequestSchema.parse(rawInput)
  return db.transaction(async tx => {
    await owned(tx, actor, id)
    await requireReadable(tx, actor, input.assetId)
    const [item] = await tx.insert(collectionItems).values({ ...input, collectionId: id, addedBy: actor.userId })
      .onConflictDoNothing().returning()
    if (!item) throw new ReferenceServiceError('CONFLICT')
    await itemsChanged(tx, actor, id, requestId)
    return itemDto(item)
  })
}

function itemWhere(id: string, assetId: string) {
  return and(eq(collectionItems.collectionId, id), eq(collectionItems.assetId, assetId))
}

export async function removeCollectionItem(db: GlimDbOrTx, actor: ActorContext, id: string,
  assetId: string, requestId: string = randomUUID()) {
  web(actor)
  await db.transaction(async tx => {
    await owned(tx, actor, id)
    await requireReadable(tx, actor, AddCollectionItemRequestSchema.shape.assetId.parse(assetId))
    const [deleted] = await tx.delete(collectionItems).where(itemWhere(id, assetId)).returning()
    if (!deleted) throw new ReferenceServiceError('NOT_FOUND')
    await itemsChanged(tx, actor, id, requestId)
  })
}

export async function toggleFavorite(db: GlimDbOrTx, actor: ActorContext, assetId: string, requestId: string = randomUUID()) {
  web(actor)
  AddCollectionItemRequestSchema.shape.assetId.parse(assetId)
  return db.transaction(async tx => {
    await tx.insert(collections).values({ ownerId: actor.userId, name: 'My Favorites', isFavorite: true })
      .onConflictDoNothing()
    // Serialize toggles even when two requests create the partial-unique favorite at once.
    const [favorite] = await tx.select({ id: collections.id }).from(collections)
      .where(and(eq(collections.ownerId, actor.userId), eq(collections.isFavorite, true))).for('update')
    if (!favorite) throw new ReferenceServiceError('CONFLICT')
    await requireReadable(tx, actor, assetId)
    const [removed] = await tx.delete(collectionItems).where(itemWhere(favorite.id, assetId)).returning()
    if (!removed) await tx.insert(collectionItems).values({ collectionId: favorite.id, assetId, addedBy: actor.userId })
    await itemsChanged(tx, actor, favorite.id, requestId)
    return { collectionId: favorite.id, favorited: !removed }
  })
}
