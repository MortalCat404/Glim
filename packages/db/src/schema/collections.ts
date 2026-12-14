import { sql } from 'drizzle-orm'
import {
  boolean, index, integer, pgTable, text, unique, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core'
import { assets } from './assets.js'
import { createdAt, timestamps, uuidKey } from './common.js'
import { citationSource, promptTarget } from './enums.js'
import { agentGrants, users } from './identity.js'

export const collections = pgTable('collections', {
  id: uuidKey(),
  ownerId: text('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  isShared: boolean('is_shared').notNull().default(false),
  isFavorite: boolean('is_favorite').notNull().default(false),
  isPinned: boolean('is_pinned').notNull().default(false),
  ...timestamps(),
}, t => [
  uniqueIndex('collections_one_favorite_per_user_idx').on(t.ownerId).where(sql`${t.isFavorite} = true`),
])

export const collectionItems = pgTable('collection_items', {
  id: uuidKey(),
  collectionId: uuid('collection_id').notNull().references(() => collections.id, { onDelete: 'cascade' }),
  assetId: uuid('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }),
  sortOrder: integer('sort_order').notNull().default(0),
  note: text('note'),
  addedBy: text('added_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
}, t => [
  unique('collection_items_collection_asset_unique').on(t.collectionId, t.assetId),
  index('collection_items_collection_order_idx').on(t.collectionId, t.sortOrder),
])

export const citations = pgTable('citations', {
  id: uuidKey(),
  assetId: uuid('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  grantId: uuid('grant_id').references(() => agentGrants.id, { onDelete: 'set null' }),
  source: citationSource('source').notNull(),
  target: promptTarget('target'),
  collectionId: uuid('collection_id').references(() => collections.id, { onDelete: 'set null' }),
  idempotencyKey: text('idempotency_key').notNull(),
  createdAt: createdAt(),
}, t => [
  unique('citations_user_idempotency_unique').on(t.userId, t.idempotencyKey),
  index('citations_asset_created_idx').on(t.assetId, t.createdAt.desc()),
  index('citations_grant_created_idx').on(t.grantId, t.createdAt.desc()),
])
