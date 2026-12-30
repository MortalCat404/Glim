import type { AnnotationDto, AssetDto, DomainSlug, GalleryCardDto, TechniqueDto, TechniqueRelationDto } from '@glim/contracts'
import { ApiClientError } from '../../lib/api-client.js'
import { useEffect, useState } from 'react'
import { domainList, type Filters } from '../../layouts/navigation.js'

export type GalleryAsset = Pick<AssetDto,
  'id' | 'code' | 'title' | 'whySaved' | 'mediaType' | 'origin' | 'licenseType' | 'spaceType' | 'status' | 'processState' |
  'currentVersion' | 'width' | 'height' | 'durationMs' | 'thumbHash' | 'dominantColors' | 'motionKind' |
  'motionCode' | 'motionIdea' | 'motionParams' | 'useTags' | 'styleTags' | 'isFeatured' | 'citationCount' |
  'completeness' | 'createdAt' | 'updatedAt'
> & Partial<Pick<AssetDto, 'sourceUrl' | 'sourceDomain' | 'sha256'>>
  & Partial<Pick<GalleryCardDto, 'techniqueIds' | 'motionCodeHash'>>

export const galleryCache = { gcTime: 60_000, staleTime: 15_000, refetchOnWindowFocus: false, retry: false } as const
export interface SearchPage {
  matchedTechniques: TechniqueDto[]
  items: GalleryAsset[]
  nextCursor: string | null
  totalCount: number | null
}
export interface SearchFacets {
  totalAssets: number
  matchedAssets: number
  domains: Partial<Record<DomainSlug, number>>
  origins: { all: number; TEAM: number; SEED: number }
}

export function buildFacetCriteria(filters: Filters) {
  const params = new URLSearchParams()
  if (filters.q) params.set('query', filters.q)
  if (filters.media) params.set('mediaType', filters.media)
  if (filters.origin) params.set('origin', filters.origin)
  for (const slug of domainList(filters.domain)) params.append('domains', slug)
  if (filters.technique) params.set('techniqueIds', filters.technique)
  for (const id of filters.exclude ?? []) params.append('excludeTechniqueIds', id)
  for (const tag of filters.useTags ?? []) params.append('useTags', tag)
  for (const tag of filters.styleTags ?? []) params.append('styleTags', tag)
  if (filters.licenseType) params.set('licenseType', filters.licenseType)
  return params.toString()
}
export interface DiscoverFeed {
  heroAsset: GalleryAsset | null
  curatedAssets: GalleryAsset[]
  highFrequencyTechniques: Array<TechniqueDto & { frequency: number }>
  recentActivity: Array<Pick<GalleryAsset, 'id' | 'code' | 'title' | 'mediaType' | 'updatedAt'>>
  coldStart: boolean
}
export interface TechniqueDetail {
  technique: TechniqueDto
  relations: Array<TechniqueRelationDto & { target: TechniqueDto }>
  demoAsset: GalleryAsset | null
  examples: Array<{ asset: GalleryAsset; annotation: Pick<AnnotationDto,
    'id' | 'techniqueId' | 'scopeType' | 'startMs' | 'endMs' | 'region'> }>
  canManageTaxonomy: boolean
}

export async function discoveryApi<T>(path: `/${string}`, signal?: AbortSignal, body?: object): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    credentials: 'same-origin', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error',
    ...(signal && { signal }),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (!response.ok) throw new ApiClientError(response.status === 401 ? 'UNAUTHORIZED'
    : response.status === 403 ? 'FORBIDDEN' : 'INTERNAL_ERROR', response.status)
  return response.json() as Promise<T>
}

export function useDebouncedTerm(value: string) {
  const [term, setTerm] = useState(value.trim())
  useEffect(() => {
    const timer = setTimeout(() => setTerm(value.trim()), 180)
    return () => clearTimeout(timer)
  }, [value])
  return value.trim() ? term : ''
}
