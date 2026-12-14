import type { AuditEventInput, MotionParams } from '@glim/contracts'
import { sql } from 'drizzle-orm'
import { text, timestamp, uuid } from 'drizzle-orm/pg-core'

// Named interfaces keep emitted table declarations from inlining Zod's recursive JSON types.
export interface StoredMotionParams extends MotionParams {}
export interface AuditDetails extends NonNullable<AuditEventInput['details']> {}

export const uuidKey = () => uuid('id').defaultRandom().primaryKey()
export const instant = (name: string) => timestamp(name, { withTimezone: true })
export const createdAt = () => instant('created_at').notNull().defaultNow()
export const updatedAt = () => instant('updated_at').notNull().defaultNow()
export const timestamps = () => ({ createdAt: createdAt(), updatedAt: updatedAt() })
export const textList = (name: string) => text(name).array().notNull().default(sql`'{}'::text[]`)
