import { MyContributionsResponseSchema } from '@glim/contracts'
import { referenceApi } from '../detail/reference-api.js'

export type ContributionSort = 'citations' | 'newest'

export function contributionKey(userId: string, sort: ContributionSort) {
  return ['me', 'contributions', userId, sort] as const
}

export async function loadContributions(sort: ContributionSort, signal: AbortSignal) {
  const response = await referenceApi('me/contributions?sort=' + sort, 'GET', undefined, signal)
  return MyContributionsResponseSchema.parse(response)
}
