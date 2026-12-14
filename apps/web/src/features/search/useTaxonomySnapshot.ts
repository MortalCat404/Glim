import { TaxonomySnapshotDtoSchema, type TechniqueDto } from '@glim/contracts'
import { useQuery } from '@tanstack/react-query'
import { discoveryApi } from './api.js'

export function useTaxonomySnapshot() {
  return useQuery({
    queryKey: ['taxonomy'],
    queryFn: async ({ signal }) => TaxonomySnapshotDtoSchema.parse(await discoveryApi('/taxonomy', signal)),
    staleTime: 300_000, retry: false,
  })
}

export function filterTechniques(techniques: readonly TechniqueDto[], query: string) {
  const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase()
  const term = normalize(query)
  return techniques.filter(item => [item.nameZh, item.nameEn, ...item.aliasesZh, ...item.aliasesEn]
    .some(name => normalize(name).includes(term)))
}
