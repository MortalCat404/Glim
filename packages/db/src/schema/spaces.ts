import { sql } from 'drizzle-orm'
import { check, index, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core'
import { createdAt, instant, timestamps, uuidKey } from './common.js'
import { spaceType } from './enums.js'
import { users } from './identity.js'

export const spaces = pgTable('spaces', {
  id: uuidKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  type: spaceType('type').notNull(),
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'set null' }),
  embargoUntil: instant('embargo_until'),
  description: text('description'),
  ...timestamps(),
}, t => [
  check('spaces_embargo_check', sql`${t.embargoUntil} IS NULL OR ${t.type} = 'PROJECT_SPACE'`),
])

export const spaceMembers = pgTable('space_members', {
  spaceId: uuid('space_id').notNull().references(() => spaces.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, t => [
  primaryKey({ columns: [t.spaceId, t.userId] }),
  index('space_members_user_space_idx').on(t.userId, t.spaceId),
])
