import { TaxonomySnapshotDtoSchema, type DomainSlug, type TaxonomySnapshotDto, type TechniqueDto } from '@glim/contracts'
import { useQuery } from '@tanstack/react-query'
import { discoveryApi } from './api.js'

export function useTaxonomySnapshot(enabled = true) {
  return useQuery({
    queryKey: ['taxonomy'],
    enabled,
    queryFn: async ({ signal }) => TaxonomySnapshotDtoSchema.parse(await discoveryApi('/taxonomy', signal)),
    staleTime: 300_000, refetchOnWindowFocus: false, retry: false,
  })
}

export function populatedDomainSlugs(snapshot?: TaxonomySnapshotDto): ReadonlySet<DomainSlug> | null {
  if (!snapshot) return null
  const activeDomainIds = new Set(
    snapshot.techniques.filter(item => item.status === 'ACTIVE').map(item => item.domainId),
  )
  if (!activeDomainIds.size) return null
  return new Set(snapshot.domains.filter(domain => activeDomainIds.has(domain.id)).map(domain => domain.slug))
}

const indexes = new WeakMap<readonly TechniqueDto[], ReadonlyMap<string, TechniqueDto>>()
export function techniquesById(techniques: readonly TechniqueDto[]) {
  let index = indexes.get(techniques)
  if (!index) {
    index = new Map(techniques.map(item => [item.id, item]))
    indexes.set(techniques, index)
  }
  return index
}

export function filterTechniques(techniques: readonly TechniqueDto[], query: string) {
  const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase()
  const term = normalize(query)
  return techniques.filter(item => [item.nameZh, item.nameEn, ...item.aliasesZh, ...item.aliasesEn]
    .some(name => normalize(name).includes(term)))
}
