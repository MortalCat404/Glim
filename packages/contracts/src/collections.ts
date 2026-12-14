import { z } from 'zod'
import { CitationSourceSchema, PromptTargetSchema } from './enums.js'
import { count, id, text, timestamp, timestamps, userId } from './internal.js'

export const CreateCollectionRequestSchema = z.strictObject({
  name: text,
  description: text.nullish(),
  isShared: z.boolean().optional(),
})

export const UpdateCollectionRequestSchema = CreateCollectionRequestSchema.partial()
  .refine(value => Object.keys(value).length > 0, 'Provide a collection change')

export const CollectionDtoSchema = z.strictObject({
  id,
  ownerId: userId,
  name: text,
  description: text.nullable(),
  isShared: z.boolean(),
  isFavorite: z.boolean(),
  itemCount: count,
  ...timestamps,
})

export const AddCollectionItemRequestSchema = z.strictObject({
  assetId: id,
  sortOrder: count.optional(),
  note: text.nullish(),
})

export const CollectionItemDtoSchema = z.strictObject({
  id,
  collectionId: id,
  assetId: id,
  sortOrder: count,
  note: text.nullable(),
  addedBy: userId,
  createdAt: timestamp,
})

export const RecordCitationRequestSchema = z.strictObject({
  assetId: id,
  source: CitationSourceSchema,
  target: PromptTargetSchema.optional(),
  collectionId: id.optional(),
  idempotencyKey: text,
})

export const CitationDtoSchema = z.strictObject({
  id,
  assetId: id,
  userId,
  grantId: id.nullable(),
  source: CitationSourceSchema,
  target: PromptTargetSchema.nullable(),
  collectionId: id.nullable(),
  createdAt: timestamp,
})

export type CreateCollectionRequest = z.infer<typeof CreateCollectionRequestSchema>
export type UpdateCollectionRequest = z.infer<typeof UpdateCollectionRequestSchema>
export type CollectionDto = z.infer<typeof CollectionDtoSchema>
export type AddCollectionItemRequest = z.infer<typeof AddCollectionItemRequestSchema>
export type CollectionItemDto = z.infer<typeof CollectionItemDtoSchema>
export type RecordCitationRequest = z.infer<typeof RecordCitationRequestSchema>
export type CitationDto = z.infer<typeof CitationDtoSchema>
