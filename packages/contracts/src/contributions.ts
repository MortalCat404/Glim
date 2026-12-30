import { z } from 'zod'
import { AssetDtoSchema } from './assets.js'
import { CitationSourceSchema, PromptTargetSchema } from './enums.js'
import { assetCode, count, id, sha256, text, timestamp } from './internal.js'

// Explicit gallery allowlist. Include source and file metadata so a bookmark
// can be distinguished from a stored thumbnail without probing the media API.
export const AssetSummaryDtoSchema = AssetDtoSchema.pick({
  id: true, code: true, title: true, whySaved: true, mediaType: true, origin: true, licenseType: true,
  spaceType: true, status: true, processState: true, currentVersion: true,
  width: true, height: true, durationMs: true, thumbHash: true, dominantColors: true,
  sourceUrl: true, sourceDomain: true, sha256: true,
  motionKind: true, motionCode: true, motionIdea: true, motionParams: true,
  useTags: true, styleTags: true, isFeatured: true, citationCount: true,
  completeness: true, createdAt: true, updatedAt: true,
}).extend({ techniqueIds: z.array(id) })

// Search and Discover defer source code to the authenticated asset detail.
// Keep the binary checksum and the UTF-8 motion code digest independent.
export const GalleryCardDtoSchema = AssetSummaryDtoSchema.omit({ sourceUrl: true, sourceDomain: true })
  .extend({ motionCode: z.null(), motionCodeHash: sha256.nullable() })
export type GalleryCardDto = z.infer<typeof GalleryCardDtoSchema>

export const ContributionStatsDtoSchema = z.strictObject({
  publishedCount: count,
  totalCitations: count,
  weeklyCitations: count,
  inboxPendingCount: count,
  staleInboxCount: count,
})

export const ContributionCitationDtoSchema = z.strictObject({
  id,
  assetId: id,
  assetCode,
  assetTitle: text.nullable(),
  actorName: text,
  agentClientName: text.nullable(),
  source: CitationSourceSchema,
  target: PromptTargetSchema.nullable(),
  createdAt: timestamp,
})

export const MyContributionsResponseSchema = z.strictObject({
  stats: ContributionStatsDtoSchema,
  assets: z.array(AssetSummaryDtoSchema),
  recentCitations: z.array(ContributionCitationDtoSchema),
})

export type AssetSummaryDto = z.infer<typeof AssetSummaryDtoSchema>
export type ContributionStatsDto = z.infer<typeof ContributionStatsDtoSchema>
export type ContributionCitationDto = z.infer<typeof ContributionCitationDtoSchema>
export type MyContributionsResponse = z.infer<typeof MyContributionsResponseSchema>
