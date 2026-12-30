import {
  CheckSimilarTechniquesResponseSchema, MergeTechniqueImpactResponseSchema, MyProposalsResponseSchema,
  TaxonomyCurationWorkspaceResponseSchema, TechniqueDtoSchema,
  type AssetDto, type CheckSimilarTechniquesRequest, type CreateTechniqueRequest, type MergeTechniqueTargetRequest,
  type ProposeTechniqueRequest, type SetTechniqueDemoRequest, type UpdateTechniqueRequest,
} from '@glim/contracts'
import { request } from '../capture/api.js'
import type { GalleryAsset, SearchPage } from '../search/api.js'

export function canPromoteAsDemo(
  asset: Pick<AssetDto, 'status' | 'spaceType' | 'licenseType'> | null | undefined,
): boolean {
  return Boolean(
    asset
    && asset.status === 'ACTIVE'
    && asset.spaceType === 'TEAM_PUBLIC'
    && asset.licenseType !== 'CONFIDENTIAL',
  )
}

export const taxonomyApi = {
  checkSimilar: async (input: CheckSimilarTechniquesRequest, signal?: AbortSignal) =>
    CheckSimilarTechniquesResponseSchema.parse(await request('/techniques/check-similar', 'POST', input, signal)),
  propose: async (input: ProposeTechniqueRequest) =>
    TechniqueDtoSchema.parse(await request('/techniques/propose', 'POST', input)),
  create: async (input: CreateTechniqueRequest) =>
    TechniqueDtoSchema.parse(await request('/techniques', 'POST', input)),
  update: async (id: string, patch: UpdateTechniqueRequest) =>
    TechniqueDtoSchema.parse(await request(`/techniques/${encodeURIComponent(id)}`, 'PATCH', patch)),
  setDemo: async (id: string, input: SetTechniqueDemoRequest) =>
    TechniqueDtoSchema.parse(await request(`/techniques/${encodeURIComponent(id)}/demo`, 'POST', input)),
  mergeImpact: async (sourceId: string, targetId: string, signal?: AbortSignal) =>
    MergeTechniqueImpactResponseSchema.parse(await request(
      `/techniques/${encodeURIComponent(sourceId)}/merge-impact?targetId=${encodeURIComponent(targetId)}`,
      'GET', undefined, signal,
    )),
  merge: async (sourceId: string, input: MergeTechniqueTargetRequest) =>
    TechniqueDtoSchema.parse(await request(`/techniques/${encodeURIComponent(sourceId)}/merge`, 'POST', input)),
  approve: async (id: string) =>
    TechniqueDtoSchema.parse(await request(`/techniques/${encodeURIComponent(id)}/approve`, 'POST', {})),
  reject: async (id: string, reason?: string) =>
    TechniqueDtoSchema.parse(await request(`/techniques/${encodeURIComponent(id)}/reject`, 'POST', reason ? { reason } : {})),
  reopen: async (id: string) =>
    TechniqueDtoSchema.parse(await request(`/techniques/${encodeURIComponent(id)}/reopen`, 'POST', {})),
  deprecate: async (id: string) =>
    TechniqueDtoSchema.parse(await request(`/techniques/${encodeURIComponent(id)}/deprecate`, 'POST', {})),
  restore: async (id: string) =>
    TechniqueDtoSchema.parse(await request(`/techniques/${encodeURIComponent(id)}/restore`, 'POST', {})),
  curationWorkspace: async (signal?: AbortSignal) =>
    TaxonomyCurationWorkspaceResponseSchema.parse(await request('/techniques/curation', 'GET', undefined, signal)),
  myProposals: async (signal?: AbortSignal) =>
    MyProposalsResponseSchema.parse(await request('/techniques/my-proposals', 'GET', undefined, signal)),
  searchDemoAssets: async (query: string, signal?: AbortSignal): Promise<GalleryAsset[]> => {
    const params = new URLSearchParams({ limit: '12', includeTotal: '0' })
    if (query.trim()) params.set('query', query.trim())
    const page = await request(`/search?${params}`, 'GET', undefined, signal) as SearchPage
    return (page.items ?? []).filter(item => canPromoteAsDemo(item))
  },
}
