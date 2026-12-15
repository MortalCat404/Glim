import type { AnnotationDto, AssetDto, TechniqueDto, TechniqueRelationDto } from '@glim/contracts'
import { ApiClientError } from '../../lib/api-client.js'
import { useEffect, useState } from 'react'

export type GalleryAsset = Pick<AssetDto,
  'id' | 'code' | 'title' | 'whySaved' | 'mediaType' | 'licenseType' | 'spaceType' | 'status' | 'processState' |
  'currentVersion' | 'width' | 'height' | 'durationMs' | 'thumbHash' | 'dominantColors' | 'motionKind' |
  'motionCode' | 'motionIdea' | 'motionParams' | 'useTags' | 'styleTags' | 'isFeatured' | 'citationCount' |
  'completeness' | 'createdAt' | 'updatedAt'
> & Partial<Pick<AssetDto, 'sourceUrl' | 'sourceDomain' | 'sha256'>> & { techniqueIds?: string[] }
export interface SearchPage {
  matchedTechniques: TechniqueDto[]
  items: GalleryAsset[]
  nextCursor: string | null
  totalCount: number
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
