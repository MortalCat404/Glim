import { z } from 'zod'
import {
  DomainSlugSchema, MediaTypeSchema, TechniqueRelationTypeSchema, TechniqueStatusSchema,
} from './enums.js'
import { assetCode, count, id, tags, text, timestamp } from './internal.js'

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

function checkSegmentRange(value: { segmentStartMs?: number | undefined; segmentEndMs?: number | undefined }, ctx: z.RefinementCtx) {
  if (value.segmentStartMs === undefined && value.segmentEndMs === undefined) return
  if (value.segmentStartMs === undefined) {
    ctx.addIssue({ code: 'custom', path: ['segmentStartMs'], message: 'A start time is required' })
  }
  if (value.segmentEndMs === undefined || (value.segmentStartMs !== undefined && value.segmentEndMs <= value.segmentStartMs)) {
    ctx.addIssue({ code: 'custom', path: ['segmentEndMs'], message: 'End must be after start' })
  }
}

export const ProposeTechniqueRequestSchema = z.strictObject({
  domainId: id,
  nameZh: text.max(120).optional(),
  nameEn: text.max(120).optional(),
  aliasesZh: tags.max(20).optional(),
  aliasesEn: tags.max(20).optional(),
  summaryZh: z.string().trim().max(2000).optional(),
  summaryEn: z.string().trim().max(2000).optional(),
  implementationGuideZh: z.string().trim().max(4000).optional(),
  implementationGuideEn: z.string().trim().max(4000).optional(),
  promptSnippetZh: z.string().trim().max(2000).optional(),
  promptSnippetEn: z.string().trim().max(2000).optional(),
  demoAssetId: id.optional(),
  sourceAssetId: id.optional(),
  segmentStartMs: count.optional(),
  segmentEndMs: count.optional(),
  suggestedAliasForId: id.optional(),
}).superRefine((value, ctx) => {
  if (!value.nameZh && !value.nameEn) {
    ctx.addIssue({ code: 'custom', message: 'Provide a name in at least one language' })
  }
  checkSegmentRange(value, ctx)
})

export const ConfusableRelationInputSchema = z.strictObject({
  relatedTechniqueId: id,
  comparisonNoteZh: z.string().trim().max(1000).nullable().optional(),
  comparisonNoteEn: z.string().trim().max(1000).nullable().optional(),
}).refine(value => Boolean(value.comparisonNoteZh || value.comparisonNoteEn),
  'Provide a key difference in at least one language')

const techniqueEditableFields = {
  domainId: id.optional(),
  nameZh: text.max(120).optional(),
  nameEn: text.max(120).optional(),
  aliasesZh: tags.max(30).optional(),
  aliasesEn: tags.max(30).optional(),
  summaryZh: z.string().trim().max(2000).optional(),
  summaryEn: z.string().trim().max(2000).optional(),
  implementationGuideZh: z.string().trim().max(4000).optional(),
  implementationGuideEn: z.string().trim().max(4000).optional(),
  promptSnippetZh: z.string().trim().max(2000).optional(),
  promptSnippetEn: z.string().trim().max(2000).optional(),
  rhythmTags: tags.max(16).optional(),
  demoAssetId: id.nullable().optional(),
  confusableRelations: z.array(ConfusableRelationInputSchema).max(20).optional(),
}

export const CreateTechniqueRequestSchema = z.strictObject({
  ...techniqueEditableFields,
  domainId: id,
}).refine(value => Boolean(value.nameZh || value.nameEn), 'Provide a name in at least one language')

export const UpdateTechniqueRequestSchema = z.strictObject(techniqueEditableFields)
  .refine(value => Object.keys(value).length > 0, 'Provide a technique change')

export const SetTechniqueDemoRequestSchema = z.strictObject({
  assetId: id.nullable(),
})

export const RejectTechniqueRequestSchema = z.strictObject({
  reason: text.max(500).optional(),
})

export const ProposedTechniquesResponseSchema = z.strictObject({
  items: z.array(TechniqueDtoSchema.extend({ status: z.literal('PROPOSED') })),
})

export const MergeTechniqueTargetRequestSchema = z.strictObject({
  targetId: id,
  attachDemoAsset: z.boolean().optional(),
  sourceAssetId: id.optional(),
  segmentStartMs: count.optional(),
  segmentEndMs: count.optional(),
}).superRefine(checkSegmentRange)

export const MergeTechniqueRequestSchema = z.strictObject({
  sourceId: id,
  targetId: id,
  attachDemoAsset: z.boolean().optional(),
  sourceAssetId: id.optional(),
  segmentStartMs: count.optional(),
  segmentEndMs: count.optional(),
}).superRefine((value, ctx) => {
  if (value.sourceId === value.targetId) {
    ctx.addIssue({ code: 'custom', path: ['targetId'], message: 'Cannot merge a technique into itself' })
  }
  checkSegmentRange(value, ctx)
})

export const TechniqueSimilarityTierSchema = z.enum(['EXACT', 'HIGH', 'RELATED'])
export const TechniqueSimilarityReasonSchema = z.enum([
  'EXACT_NAME', 'EXACT_ALIAS', 'SUBSTRING', 'TOKEN_OVERLAP', 'BIGRAM', 'EDIT_DISTANCE',
])

export const CheckSimilarTechniquesRequestSchema = z.strictObject({
  query: z.string().trim().min(1).max(200),
  nameEn: z.string().trim().max(200).optional(),
  domainId: id.optional(),
  excludeId: id.optional(),
  limit: z.int().min(1).max(12).optional(),
})

export const TechniqueSimilarityMatchSchema = z.strictObject({
  tier: TechniqueSimilarityTierSchema,
  score: z.number().min(0).max(1),
  reason: TechniqueSimilarityReasonSchema,
  matchedTerm: z.string(),
  technique: TechniqueDtoSchema,
})

export const CheckSimilarTechniquesResponseSchema = z.strictObject({
  matches: z.array(TechniqueSimilarityMatchSchema),
})

export const MergeTechniqueImpactResponseSchema = z.strictObject({
  sourceId: id,
  targetId: id,
  affectedAssetCount: count,
  annotationCount: count,
  overlappingAnnotationCount: count,
  relationCount: count,
  aliasCountToAdd: count,
})

export const CurationDemoSummarySchema = z.strictObject({
  id,
  code: assetCode,
  title: z.string().nullable(),
  mediaType: MediaTypeSchema,
  currentVersion: z.int().positive(),
})

export const ProposalCurationItemSchema = z.strictObject({
  technique: TechniqueDtoSchema,
  proposedByName: z.string().nullable(),
  demoAsset: CurationDemoSummarySchema.nullable(),
  declineReason: z.string().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
  similarMatches: z.array(TechniqueSimilarityMatchSchema),
})

export const CurationTechniqueItemSchema = z.strictObject({
  technique: TechniqueDtoSchema,
  confirmedAssetCount: count,
  annotationCount: count,
  confusableCount: count,
  demoAsset: CurationDemoSummarySchema.nullable(),
  updatedAt: timestamp,
})

export const TaxonomyCurationWorkspaceResponseSchema = z.strictObject({
  health: z.strictObject({
    pendingCount: count,
    activeCount: count,
    deprecatedCount: count,
    promotedDemoCount: count,
    aliasCount: count,
    zeroAssetActiveCount: count,
  }),
  pendingProposals: z.array(ProposalCurationItemSchema),
  resolvedProposals: z.array(ProposalCurationItemSchema),
  techniques: z.array(CurationTechniqueItemSchema),
})

export const MyProposalsResponseSchema = z.strictObject({
  items: z.array(z.strictObject({
    technique: TechniqueDtoSchema,
    declineReason: z.string().nullable(),
    mergedIntoCode: z.string().nullable(),
    mergedIntoNameZh: z.string().nullable(),
    mergedIntoNameEn: z.string().nullable(),
    createdAt: timestamp,
    updatedAt: timestamp,
  })),
})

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
export type ConfusableRelationInput = z.infer<typeof ConfusableRelationInputSchema>
export type CreateTechniqueRequest = z.infer<typeof CreateTechniqueRequestSchema>
export type UpdateTechniqueRequest = z.infer<typeof UpdateTechniqueRequestSchema>
export type SetTechniqueDemoRequest = z.infer<typeof SetTechniqueDemoRequestSchema>
export type RejectTechniqueRequest = z.infer<typeof RejectTechniqueRequestSchema>
export type ProposedTechniquesResponse = z.infer<typeof ProposedTechniquesResponseSchema>
export type MergeTechniqueTargetRequest = z.infer<typeof MergeTechniqueTargetRequestSchema>
export type MergeTechniqueRequest = z.infer<typeof MergeTechniqueRequestSchema>
export type TechniqueSimilarityTier = z.infer<typeof TechniqueSimilarityTierSchema>
export type TechniqueSimilarityReason = z.infer<typeof TechniqueSimilarityReasonSchema>
export type CheckSimilarTechniquesRequest = z.infer<typeof CheckSimilarTechniquesRequestSchema>
export type TechniqueSimilarityMatch = z.infer<typeof TechniqueSimilarityMatchSchema>
export type CheckSimilarTechniquesResponse = z.infer<typeof CheckSimilarTechniquesResponseSchema>
export type MergeTechniqueImpactResponse = z.infer<typeof MergeTechniqueImpactResponseSchema>
export type CurationDemoSummary = z.infer<typeof CurationDemoSummarySchema>
export type ProposalCurationItem = z.infer<typeof ProposalCurationItemSchema>
export type CurationTechniqueItem = z.infer<typeof CurationTechniqueItemSchema>
export type TaxonomyCurationWorkspaceResponse = z.infer<typeof TaxonomyCurationWorkspaceResponseSchema>
export type MyProposalsResponse = z.infer<typeof MyProposalsResponseSchema>
export type TaxonomySnapshotDto = z.infer<typeof TaxonomySnapshotDtoSchema>
