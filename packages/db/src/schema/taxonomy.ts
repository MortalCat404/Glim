import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn, check, index, integer, pgTable, text, unique, uuid,
} from 'drizzle-orm/pg-core'
import { tsvector } from '../custom-types.js'
import { assets } from './assets.js'
import { createdAt, textList, timestamps, uuidKey } from './common.js'
import { domainSlug, techniqueRelationType, techniqueStatus } from './enums.js'
import { users } from './identity.js'

export const domains = pgTable('domains', {
  id: uuidKey(),
  slug: domainSlug('slug').notNull().unique(),
  nameZh: text('name_zh').notNull(),
  nameEn: text('name_en').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps(),
})

export const techniques = pgTable('techniques', {
  id: uuidKey(),
  code: text('code').notNull().unique(),
  domainId: uuid('domain_id').notNull().references(() => domains.id, { onDelete: 'restrict' }),
  nameZh: text('name_zh').notNull(),
  nameEn: text('name_en').notNull(),
  aliasesZh: textList('aliases_zh'),
  aliasesEn: textList('aliases_en'),
  summaryZh: text('summary_zh').notNull().default(''),
  summaryEn: text('summary_en').notNull().default(''),
  implementationGuideZh: text('implementation_guide_zh').notNull().default(''),
  implementationGuideEn: text('implementation_guide_en').notNull().default(''),
  promptSnippetZh: text('prompt_snippet_zh').notNull().default(''),
  promptSnippetEn: text('prompt_snippet_en').notNull().default(''),
  rhythmTags: textList('rhythm_tags'),
  demoAssetId: uuid('demo_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  status: techniqueStatus('status').notNull().default('ACTIVE'),
  mergedIntoId: uuid('merged_into_id').references((): AnyPgColumn => techniques.id, { onDelete: 'set null' }),
  proposedBy: text('proposed_by').references(() => users.id, { onDelete: 'set null' }),
  approvedBy: text('approved_by').references(() => users.id, { onDelete: 'set null' }),
  searchTokens: text('search_tokens').notNull().default(''),
  searchVector: tsvector('search_vector'),
  ...timestamps(),
}, t => [
  check('techniques_code_check', sql`${t.code} ~ '^T-[0-9]+$'`),
  check('techniques_not_self_check', sql`${t.mergedIntoId} IS DISTINCT FROM ${t.id}`),
  check('techniques_merge_target_check', sql`${t.status} <> 'MERGED' OR ${t.mergedIntoId} IS NOT NULL`),
  index('techniques_domain_status_idx').on(t.domainId, t.status),
  index('techniques_search_vector_gin').using('gin', t.searchVector),
  index('techniques_search_tokens_trgm_gin').using('gin', t.searchTokens.op('gin_trgm_ops')),
])

export const techniqueRelations = pgTable('technique_relations', {
  id: uuidKey(),
  techniqueId: uuid('technique_id').notNull().references(() => techniques.id, { onDelete: 'cascade' }),
  relatedTechniqueId: uuid('related_technique_id').notNull().references(() => techniques.id, { onDelete: 'cascade' }),
  type: techniqueRelationType('type').notNull(),
  comparisonNoteZh: text('comparison_note_zh'),
  comparisonNoteEn: text('comparison_note_en'),
  createdAt: createdAt(),
}, t => [
  unique('technique_relations_pair_type_unique').on(t.techniqueId, t.relatedTechniqueId, t.type),
  check('technique_relations_not_self_check', sql`${t.techniqueId} <> ${t.relatedTechniqueId}`),
])
