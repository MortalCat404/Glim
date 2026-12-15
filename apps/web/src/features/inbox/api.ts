import {
  AnnotationDtoSchema, AssetDtoSchema, TaxonomySnapshotDtoSchema, type AssetDto, type ConfirmAnnotationRequest,
  type DomainDto, type TechniqueDto, type UpdateAnnotationRequest, type UpdateAssetRequest,
} from '@glim/contracts'
import { captureApi, request } from '../capture/api.js'

export type InboxItem = AssetDto & { shotsMs: number[] }
export interface InboxResult { items: InboxItem[]; nextCursor: string | null }
export interface InboxTaxonomy { domains: DomainDto[]; techniques: TechniqueDto[] }

async function list(options: { cursor?: string; includeIncompleteTeam?: boolean; limit?: number } = {},
  signal?: AbortSignal): Promise<InboxResult> {
  const params = new URLSearchParams()
  if (options.cursor) params.set('cursor', options.cursor)
  if (options.includeIncompleteTeam) params.set('includeIncompleteTeam', 'true')
  if (options.limit) params.set('limit', String(options.limit))
  const value = await request('/inbox?' + params, 'GET', undefined, signal) as Record<string, unknown>
  const { items, nextCursor } = value
  if (!Array.isArray(items) || !(nextCursor === null || typeof nextCursor === 'string')) throw new Error('INVALID_INBOX')
  return { nextCursor, items: items.map((row: Record<string, unknown>) => ({
    ...AssetDtoSchema.strip().parse(row),
    shotsMs: Array.isArray(row.shotsMs) ? row.shotsMs.filter(n => Number.isSafeInteger(n) && n >= 0) : [],
  })) }
}

async function taxonomy(signal?: AbortSignal): Promise<InboxTaxonomy> {
  const snapshot = TaxonomySnapshotDtoSchema.parse(await request('/taxonomy', 'GET', undefined, signal))
  return {
    domains: snapshot.domains,
    techniques: snapshot.techniques.filter(t => t.status === 'ACTIVE'),
  }
}

const note = (id: string, annotationId: string) => `/assets/${id}/annotations/${annotationId}`

export const inboxApi = {
  list,
  taxonomy,
  techniques: captureApi.techniques,
  update: (id: string, patch: UpdateAssetRequest) => captureApi.update(id, patch),
  publish: async (id: string) => AssetDtoSchema.parse(await request(`/assets/${id}/publish`, 'POST')),
  retry: async (id: string) => {
    const result = await request(`/assets/${id}/retry-processing`, 'POST') as Record<string, unknown>
    if (result?.assetId !== id || result.processState !== 'PENDING') throw new Error('RETRY_FAILED')
  },
  add: captureApi.annotate,
  updateAnnotation: async (id: string, annotationId: string, patch: UpdateAnnotationRequest) =>
    AnnotationDtoSchema.parse(await request(note(id, annotationId), 'PATCH', patch)),
  confirm: async (id: string, annotationId: string, patch: ConfirmAnnotationRequest = {}) =>
    AnnotationDtoSchema.parse(await request(note(id, annotationId) + '/confirm', 'POST', patch)),
  reject: (id: string, annotationId: string) => request(note(id, annotationId) + '/reject', 'POST'),
  deleteAnnotation: (id: string, annotationId: string) => request(note(id, annotationId), 'DELETE'),
}
