import type { NormalizedRegion } from '@glim/contracts'
import { sql } from 'drizzle-orm'
import { check, index, integer, jsonb, pgTable, real, text, uuid } from 'drizzle-orm/pg-core'
import { assets } from './assets.js'
import { instant, type StoredMotionParams, timestamps, uuidKey } from './common.js'
import { annotationScopeType, annotationState } from './enums.js'
import { users } from './identity.js'
import { techniques } from './taxonomy.js'

export const annotations = pgTable('annotations', {
  id: uuidKey(),
  assetId: uuid('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }),
  techniqueId: uuid('technique_id').notNull().references(() => techniques.id, { onDelete: 'restrict' }),
  state: annotationState('state').notNull().default('CONFIRMED'),
  scopeType: annotationScopeType('scope_type').notNull().default('WHOLE'),
  startMs: integer('start_ms'),
  endMs: integer('end_ms'),
  region: jsonb('region').$type<NormalizedRegion>(),
  motionParams: jsonb('motion_params').$type<StoredMotionParams>(),
  note: text('note'),
  confidence: real('confidence'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  confirmedBy: text('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
  confirmedAt: instant('confirmed_at'),
  rejectedAt: instant('rejected_at'),
  ...timestamps(),
}, t => [
  check('annotations_confidence_check', sql`
    ${t.confidence} IS NULL OR (${t.confidence} >= 0 AND ${t.confidence} <= 1)`),
  check('annotations_scope_check', sql`
    (${t.scopeType} = 'WHOLE' AND ${t.startMs} IS NULL AND ${t.endMs} IS NULL AND ${t.region} IS NULL)
    OR (${t.scopeType} = 'TIME_RANGE' AND ${t.startMs} IS NOT NULL AND ${t.endMs} IS NOT NULL
      AND ${t.startMs} >= 0 AND ${t.endMs} > ${t.startMs} AND ${t.region} IS NULL)
    OR (${t.scopeType} = 'REGION' AND ${t.region} IS NOT NULL AND ${t.startMs} IS NULL AND ${t.endMs} IS NULL)`),
  index('annotations_asset_state_idx').on(t.assetId, t.state),
  index('annotations_technique_state_idx').on(t.techniqueId, t.state),
])
