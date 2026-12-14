import { z } from 'zod'
import { DomainSlugSchema, LocaleSchema, PromptTargetSchema } from './enums.js'
import { assetCode, count, id, tags, text } from './internal.js'

const maxItems = 20

export const PromptReferenceItemInputSchema = z.strictObject({
  assetId: id,
  annotationIds: z.array(id).optional(),
  borrow: z.array(DomainSlugSchema).optional(),
  doNotBorrow: tags.optional(),
})

export const CompilePromptRequestSchema = z.strictObject({
  items: z.array(PromptReferenceItemInputSchema).min(1).max(maxItems),
  purpose: text,
  target: PromptTargetSchema,
  taskDescription: text.optional(),
  locale: LocaleSchema.optional(),
})

export const PromptSkeletonSchema = z.strictObject({
  source: text,
  borrow: text,
  doNotBorrow: z.string(),
  purpose: text,
  outputGuidance: text,
})

export const PromptConflictWarningSchema = z.strictObject({
  code: z.enum(['RHYTHM_CONFLICT', 'STYLE_CONFLICT', 'INSPIRATION_GUARDRAIL']),
  assetIds: z.array(id).min(1).max(maxItems),
  message: text,
})

export const CompilePromptResponseSchema = z.strictObject({
  prompt: text,
  skeleton: PromptSkeletonSchema,
  warnings: z.array(PromptConflictWarningSchema),
})

export const SharePickQuerySchema = z.strictObject({
  pick: z.string().refine(pick => {
    const codes = pick.split(',')
    return codes.length <= maxItems && codes.every(code => assetCode.safeParse(code).success)
  }, 'Expected 1 to 20 comma-separated asset codes'),
})

// Only report the count for removed items. Do not disclose their IDs or reasons.
export const SharePickResolutionSchema = z.strictObject({
  items: z.array(z.strictObject({ assetId: id, code: assetCode })).max(maxItems),
  filteredCount: count.max(maxItems),
})

export type PromptReferenceItemInput = z.infer<typeof PromptReferenceItemInputSchema>
export type CompilePromptRequest = z.infer<typeof CompilePromptRequestSchema>
export type PromptSkeleton = z.infer<typeof PromptSkeletonSchema>
export type PromptConflictWarning = z.infer<typeof PromptConflictWarningSchema>
export type CompilePromptResponse = z.infer<typeof CompilePromptResponseSchema>
export type SharePickQuery = z.infer<typeof SharePickQuerySchema>
export type SharePickResolution = z.infer<typeof SharePickResolutionSchema>
