import { z } from 'zod'
import {
  DomainSlugSchema, TechniqueRelationTypeSchema, TechniqueStatusSchema,
} from './enums.js'
import { count, id, tags, text, timestamp } from './internal.js'

const names = { nameZh: text, nameEn: text }

export const DomainDtoSchema = z.strictObject({
  id,
  slug: DomainSlugSchema,
  ...names,
  sortOrder: count,
})

export const TechniqueDtoSchema = z.strictObject({
  id,
  code: z.string().regex(/^T-\d+$/),
  domainId: id,
  ...names,
  aliasesZh: tags,
  aliasesEn: tags,
  summaryZh: z.string(),
  summaryEn: z.string(),
  implementationGuideZh: z.string(),
  implementationGuideEn: z.string(),
  promptSnippetZh: z.string(),
  promptSnippetEn: z.string(),
  rhythmTags: tags,
  demoAssetId: id.nullable(),
  status: TechniqueStatusSchema,
  mergedIntoId: id.nullable(),
})

export const TechniqueRelationDtoSchema = z.strictObject({
  techniqueId: id,
  relatedTechniqueId: id,
  type: TechniqueRelationTypeSchema,
  comparisonNoteZh: z.string().nullable(),
  comparisonNoteEn: z.string().nullable(),
})

export const ProposeTechniqueRequestSchema = z.strictObject({
  domainId: id,
  nameZh: text.optional(),
  nameEn: text.optional(),
  summaryZh: text.optional(),
  summaryEn: text.optional(),
  demoAssetId: id.optional(),
}).refine(value => value.nameZh || value.nameEn, 'Provide a name in at least one language')

export const ProposedTechniquesResponseSchema = z.strictObject({
  items: z.array(TechniqueDtoSchema.extend({ status: z.literal('PROPOSED') })),
})

export const MergeTechniqueTargetRequestSchema = z.strictObject({
  targetId: id,
})
export const MergeTechniqueRequestSchema = MergeTechniqueTargetRequestSchema.extend({
  sourceId: id,
}).refine(value => value.sourceId !== value.targetId, 'Cannot merge a technique into itself')

export const TaxonomySnapshotDtoSchema = z.strictObject({
  updatedAt: timestamp,
  domains: z.array(DomainDtoSchema),
  techniques: z.array(TechniqueDtoSchema),
  relations: z.array(TechniqueRelationDtoSchema),
})

export type DomainDto = z.infer<typeof DomainDtoSchema>
export type TechniqueDto = z.infer<typeof TechniqueDtoSchema>
export type TechniqueRelationDto = z.infer<typeof TechniqueRelationDtoSchema>
export type ProposeTechniqueRequest = z.infer<typeof ProposeTechniqueRequestSchema>
export type ProposedTechniquesResponse = z.infer<typeof ProposedTechniquesResponseSchema>
export type MergeTechniqueTargetRequest = z.infer<typeof MergeTechniqueTargetRequestSchema>
export type MergeTechniqueRequest = z.infer<typeof MergeTechniqueRequestSchema>
export type TaxonomySnapshotDto = z.infer<typeof TaxonomySnapshotDtoSchema>
