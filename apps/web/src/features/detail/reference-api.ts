import {
  ApiErrorSchema, AssetTombstoneDtoSchema, CompilePromptResponseSchema,
  type AssetDto, type AssetTombstoneDto, type CitationDto, type CollectionDto, type CollectionItemDto,
  type CompilePromptRequest, type CompilePromptResponse, type DomainSlug, type PolicyCapabilities, type TechniqueDto,
} from '@glim/contracts'
import { useEffect, useState } from 'react'
import { ApiClientError } from '../../lib/api-client.js'

export type AssetSummary = Pick<AssetDto, 'id' | 'code' | 'title' | 'currentVersion' | 'licenseType' | 'mediaType'>
export interface AssetDetail {
  kind: 'asset'
  asset: AssetDto
  annotationsWithTechniques: {
    annotation: AssetDto['annotations'][number]
    domainSlug: DomainSlug
    technique: Pick<TechniqueDto, 'code' | 'nameZh' | 'nameEn'>
  }[]
  markdownSpec: string | null
  sameTechniqueClips: (Omit<AssetSummary, 'licenseType'> & { startMs: number | null; endMs: number | null })[]
  citations: CitationDto[]
  capabilities: PolicyCapabilities
}
export interface CollectionDetail {
  collection: CollectionDto
  items: (CollectionItemDto & { asset: AssetSummary })[]
}

export class ArchivedError extends Error {
  constructor(readonly tombstone: AssetTombstoneDto) { super('ASSET_ARCHIVED') }
}

export async function referenceApi<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/v1/' + path, {
    method, credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' }, signal: signal ?? null,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (response.status === 204) return undefined as T
  if ([401, 403, 404].includes(response.status)) {
    const failure = ApiErrorSchema.safeParse(await response.json().catch(() => null)).data
    throw new ApiClientError(failure?.code ?? 'NOT_FOUND', response.status, failure?.requestId)
  }
  const data: unknown = await response.json()
  if (!response.ok) {
    const error = ApiErrorSchema.parse(data)
    if (response.status === 410 && error.code === 'ASSET_ARCHIVED') {
      throw new ArchivedError(AssetTombstoneDtoSchema.parse(error.details?.tombstone))
    }
    throw new ApiClientError(error.code, response.status, error.requestId)
  }
  return data as T
}

export function loadAssetDetail(id: string, signal?: AbortSignal) {
  return referenceApi<AssetDetail>('assets/' + encodeURIComponent(id), 'GET', undefined, signal)
}

export async function compile(input: CompilePromptRequest, signal?: AbortSignal) {
  return CompilePromptResponseSchema.parse(await referenceApi('prompts/compile', 'POST', input, signal))
}

export function usePromptPreview(input: CompilePromptRequest | null) {
  const key = input && JSON.stringify(input)
  const [state, setState] = useState<{ key: string; result?: CompilePromptResponse; error?: unknown }>()
  useEffect(() => {
    if (!key) { setState(undefined); return }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void compile(JSON.parse(key), controller.signal).then(result => {
        if (!controller.signal.aborted) setState({ key, result })
      }, error => {
        if (!controller.signal.aborted) setState({ key, error })
      })
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [key])
  return state?.key === key ? state : undefined
}

export async function citeCopies(input: CompilePromptRequest, source: 'WEB_COPY' | 'WEB_BASKET') {
  const ids = new Set(input.items.map(item => item.assetId))
  await Promise.all([...ids].map(assetId => {
    // getRandomValues is also available on insecure origins where clipboard.writeText is absent.
    const idempotencyKey = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    return referenceApi<CitationDto>('citations', 'POST', { assetId, source, target: input.target, idempotencyKey })
  }))
}
