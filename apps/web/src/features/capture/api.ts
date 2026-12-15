import {
  AnnotationDtoSchema, ApiErrorSchema, AssetDtoSchema, CompleteUploadResponseSchema, DuplicateMatchDtoSchema, ErrorCodeSchema, InitUploadRequestSchema,
  InitUploadResponseSchema, TaxonomySnapshotDtoSchema, type CreateAnnotationRequest, type CreateAssetRequest,
  type UpdateAssetRequest,
} from '@glim/contracts'
import { ApiClientError } from '../../lib/api-client.js'

export async function request(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch('/api/v1' + path, {
    method, credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'strict-origin',
    ...(signal && { signal }),
    ...(data !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  })
  if (response.status === 204) return
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const code = (body as { code?: unknown } | null)?.code
    if (code === 'ENCRYPTION_KEY_MISSING') throw new Error(code)
    const failure = ApiErrorSchema.safeParse(body).data
    throw new ApiClientError(failure?.code ?? ErrorCodeSchema.safeParse(code).data ?? 'INTERNAL_ERROR',
      response.status, failure?.requestId)
  }
  return body
}

async function checkDuplicates(data: { sourceUrl?: string; sha256?: string; phash?: string }, signal?: AbortSignal) {
  const result = await request('/assets/check-duplicates', 'POST', data, signal)
  return DuplicateMatchDtoSchema.array().parse((result as { duplicates?: unknown })?.duplicates)
}

async function stage(file: File, signal: AbortSignal) {
  const info = InitUploadRequestSchema.parse({
    fileName: file.name, mimeType: file.type, sizeBytes: file.size,
    mediaType: file.type.startsWith('video/') ? 'VIDEO' : 'IMAGE',
  })
  const upload = InitUploadResponseSchema.parse(await request('/uploads/init', 'POST', info, signal))
  const target = new URL(upload.uploadUrl, location.origin)
  if (target.origin !== location.origin && target.protocol !== 'https:') throw new Error('INVALID_UPLOAD_URL')
  const transfer = fetch(target, {
    method: upload.method, headers: upload.headers, body: file, signal, credentials: 'same-origin',
    redirect: 'error', referrerPolicy: 'no-referrer',
  })
  const subtle = globalThis.crypto?.subtle
  const matches = subtle ? file.arrayBuffer().then(bytes => subtle.digest('SHA-256', bytes))
    .then(hash => Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join(''))
    .then(sha256 => checkDuplicates({ sha256 }, signal)) : []
  const [response, duplicates] = await Promise.all([transfer, matches])
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiClientError(ErrorCodeSchema.safeParse(body?.code).data ??
      (response.status === 413 ? 'FILE_TOO_LARGE' : 'UPLOAD_SESSION_INVALID'), response.status)
  }
  return { sessionId: upload.sessionId, duplicates }
}

export const captureApi = {
  stage, checkDuplicates,
  existing: async (id: string, signal: AbortSignal) => {
    const result = await request(`/assets/${id}`, 'GET', undefined, signal)
    return AssetDtoSchema.parse((result as { asset?: unknown })?.asset)
  },
  complete: async (sessionId: string, meta: Pick<CreateAssetRequest, 'whySaved' | 'spaceType' | 'licenseType'>) =>
    CompleteUploadResponseSchema.parse(await request(`/uploads/${sessionId}/complete`, 'POST', { sessionId, ...meta })),
  create: async (input: CreateAssetRequest) =>
    CompleteUploadResponseSchema.parse(await request('/assets', 'POST', input)),
  update: async (id: string, patch: UpdateAssetRequest) =>
    AssetDtoSchema.parse(await request(`/assets/${id}`, 'PATCH', patch)),
  merge: async (id: string, input: { appendWhySaved?: string; annotations?: CreateAnnotationRequest[] }) =>
    AssetDtoSchema.parse(await request(`/assets/${id}/merge-contribution`, 'POST', input)),
  annotate: async (id: string, input: CreateAnnotationRequest) =>
    AnnotationDtoSchema.parse(await request(`/assets/${id}/annotations`, 'POST', input)),
  techniques: async (signal: AbortSignal) => {
    const snapshot = TaxonomySnapshotDtoSchema.parse(await request('/taxonomy', 'GET', undefined, signal))
    return snapshot.techniques.filter(t => t.status === 'ACTIVE')
  },
}
