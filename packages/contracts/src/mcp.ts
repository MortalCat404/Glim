import { z } from 'zod'
import {
  AnnotationDtoSchema, AssetDtoSchema, CreateAnnotationRequestSchema, CreateAssetRequestSchema,
} from './assets.js'
import { CitationDtoSchema, RecordCitationRequestSchema } from './collections.js'
import {
  AssetOriginSchema, DomainSlugSchema, LicenseTypeSchema, LocaleSchema, MediaTypeSchema, type McpScope,
} from './enums.js'
import { assetCode, fraction, id, tags, text } from './internal.js'
import { CompilePromptRequestSchema, CompilePromptResponseSchema } from './prompts.js'
import {
  TaxonomySnapshotDtoSchema, TechniqueDtoSchema, TechniqueRelationDtoSchema,
} from './taxonomy.js'

export const McpToolNameSchema = z.enum([
  'search_assets', 'get_asset', 'search_techniques', 'get_technique', 'list_taxonomy',
  'compose_reference_prompt', 'record_citation', 'submit_draft', 'list_inbox', 'suggest_annotations',
])
export type McpToolName = z.infer<typeof McpToolNameSchema>

export const MCP_TOOL_SCOPES = Object.freeze({
  search_assets: 'glim:read',
  get_asset: 'glim:read',
  search_techniques: 'glim:read',
  get_technique: 'glim:read',
  list_taxonomy: 'glim:read',
  compose_reference_prompt: 'glim:read',
  record_citation: 'glim:cite',
  submit_draft: 'glim:inbox:write',
  list_inbox: 'glim:inbox:write',
  suggest_annotations: 'glim:inbox:write',
} as const satisfies Record<McpToolName, McpScope>)

const page = { cursor: text.optional(), limit: z.int().min(1).max(100).optional() }
const nextCursor = text.nullable()
const publicAsset = AssetDtoSchema.extend({
  status: z.literal('ACTIVE'),
  spaceType: z.literal('TEAM_PUBLIC'),
  licenseType: z.enum(['INTERNAL_ORIGINAL', 'COMMERCIAL', 'EXTERNAL_INSPIRATION']),
})
const assetSummary = publicAsset.pick({
  id: true, code: true, title: true, whySaved: true, mediaType: true, origin: true, licenseType: true,
  spaceType: true, status: true, useTags: true, styleTags: true,
})

export const McpSearchAssetsInputSchema = z.strictObject({
  ...page,
  query: text.optional(),
  mediaType: MediaTypeSchema.optional(),
  origin: AssetOriginSchema.optional(),
  licenseType: LicenseTypeSchema.optional(),
  domains: z.array(DomainSlugSchema).optional(),
  techniqueIds: z.array(id).optional(),
  excludeTechniqueIds: z.array(id).optional(),
  useTags: tags.optional(),
  styleTags: tags.optional(),
})
export const McpSearchAssetsOutputSchema = z.strictObject({
  items: z.array(assetSummary),
  nextCursor,
})

export const McpGetAssetInputSchema = z.strictObject({ assetId: id })
export const McpGetAssetOutputSchema = z.strictObject({ asset: publicAsset, markdown: text })

export const McpSearchTechniquesInputSchema = z.strictObject({
  ...page,
  query: text,
  domain: DomainSlugSchema.optional(),
  locale: LocaleSchema.optional(),
})
export const McpSearchTechniquesOutputSchema = z.strictObject({
  items: z.array(TechniqueDtoSchema),
  nextCursor,
})

export const McpGetTechniqueInputSchema = z.strictObject({ techniqueId: id })
export const McpGetTechniqueOutputSchema = z.strictObject({
  technique: TechniqueDtoSchema,
  relations: z.array(TechniqueRelationDtoSchema),
  demoAsset: assetSummary.nullable(),
})

export const McpListTaxonomyInputSchema = z.strictObject({})
export const McpListTaxonomyOutputSchema = TaxonomySnapshotDtoSchema

export const McpComposeReferencePromptInputSchema = CompilePromptRequestSchema
export const McpComposeReferencePromptOutputSchema = CompilePromptResponseSchema

export const McpRecordCitationInputSchema = RecordCitationRequestSchema.extend({
  source: z.literal('MCP_AGENT').default('MCP_AGENT'),
})
export const McpRecordCitationOutputSchema = CitationDtoSchema.extend({
  source: z.literal('MCP_AGENT'),
  grantId: id,
})

// The service binds ownerId and grantId from the authenticated actor. It must
// verify ownership and active draft status before resolving any inbox asset ID.
const draftSpace = z.literal('PERSONAL_DRAFT')
const suggestion = CreateAnnotationRequestSchema.safeExtend({
  state: z.literal('AI').default('AI'),
  confidence: fraction.optional(),
})
const savedSuggestion = AnnotationDtoSchema.safeExtend({ state: z.literal('AI') })

export const McpSubmitDraftInputSchema = CreateAssetRequestSchema.safeExtend({
  spaceType: draftSpace.default('PERSONAL_DRAFT'),
  spaceId: z.null().optional(),
  annotations: z.array(suggestion).optional(),
})
export const McpSubmitDraftOutputSchema = z.strictObject({
  assetId: id,
  code: assetCode,
  spaceType: draftSpace,
  status: z.literal('ACTIVE'),
  annotations: z.array(savedSuggestion),
})

export const McpListInboxInputSchema = z.strictObject(page)
export const McpListInboxOutputSchema = z.strictObject({
  items: z.array(AssetDtoSchema.extend({
    status: z.literal('ACTIVE'),
    spaceType: draftSpace,
  })),
  nextCursor,
})

export const McpSuggestAnnotationsInputSchema = z.strictObject({
  assetId: id,
  annotations: z.array(suggestion).min(1),
})
export const McpSuggestAnnotationsOutputSchema = z.strictObject({
  assetId: id,
  spaceType: draftSpace,
  annotations: z.array(savedSuggestion).min(1),
})

function tool<I extends z.ZodObject, O extends z.ZodObject>(input: I, output: O) {
  return Object.freeze({ input, output })
}

export const MCP_TOOL_SCHEMAS = Object.freeze({
  search_assets: tool(McpSearchAssetsInputSchema, McpSearchAssetsOutputSchema),
  get_asset: tool(McpGetAssetInputSchema, McpGetAssetOutputSchema),
  search_techniques: tool(McpSearchTechniquesInputSchema, McpSearchTechniquesOutputSchema),
  get_technique: tool(McpGetTechniqueInputSchema, McpGetTechniqueOutputSchema),
  list_taxonomy: tool(McpListTaxonomyInputSchema, McpListTaxonomyOutputSchema),
  compose_reference_prompt: tool(McpComposeReferencePromptInputSchema, McpComposeReferencePromptOutputSchema),
  record_citation: tool(McpRecordCitationInputSchema, McpRecordCitationOutputSchema),
  submit_draft: tool(McpSubmitDraftInputSchema, McpSubmitDraftOutputSchema),
  list_inbox: tool(McpListInboxInputSchema, McpListInboxOutputSchema),
  suggest_annotations: tool(McpSuggestAnnotationsInputSchema, McpSuggestAnnotationsOutputSchema),
} satisfies Record<McpToolName, { input: z.ZodObject, output: z.ZodObject }>)

// A caller can omit defaulted fields. Named types below describe parsed data.
export type McpToolInput<T extends McpToolName> = z.input<typeof MCP_TOOL_SCHEMAS[T]['input']>
export type McpToolOutput<T extends McpToolName> = z.output<typeof MCP_TOOL_SCHEMAS[T]['output']>

export type McpSearchAssetsInput = z.infer<typeof McpSearchAssetsInputSchema>
export type McpSearchAssetsOutput = z.infer<typeof McpSearchAssetsOutputSchema>
export type McpGetAssetInput = z.infer<typeof McpGetAssetInputSchema>
export type McpGetAssetOutput = z.infer<typeof McpGetAssetOutputSchema>
export type McpSearchTechniquesInput = z.infer<typeof McpSearchTechniquesInputSchema>
export type McpSearchTechniquesOutput = z.infer<typeof McpSearchTechniquesOutputSchema>
export type McpGetTechniqueInput = z.infer<typeof McpGetTechniqueInputSchema>
export type McpGetTechniqueOutput = z.infer<typeof McpGetTechniqueOutputSchema>
export type McpListTaxonomyInput = z.infer<typeof McpListTaxonomyInputSchema>
export type McpListTaxonomyOutput = z.infer<typeof McpListTaxonomyOutputSchema>
export type McpComposeReferencePromptInput = z.infer<typeof McpComposeReferencePromptInputSchema>
export type McpComposeReferencePromptOutput = z.infer<typeof McpComposeReferencePromptOutputSchema>
export type McpRecordCitationInput = z.infer<typeof McpRecordCitationInputSchema>
export type McpRecordCitationOutput = z.infer<typeof McpRecordCitationOutputSchema>
export type McpSubmitDraftInput = z.infer<typeof McpSubmitDraftInputSchema>
export type McpSubmitDraftOutput = z.infer<typeof McpSubmitDraftOutputSchema>
export type McpListInboxInput = z.infer<typeof McpListInboxInputSchema>
export type McpListInboxOutput = z.infer<typeof McpListInboxOutputSchema>
export type McpSuggestAnnotationsInput = z.infer<typeof McpSuggestAnnotationsInputSchema>
export type McpSuggestAnnotationsOutput = z.infer<typeof McpSuggestAnnotationsOutputSchema>
