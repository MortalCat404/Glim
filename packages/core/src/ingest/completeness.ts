import type { AnnotationState, LicenseType, ProcessState, SpaceType } from '@glim/contracts'

interface SearchFields {
  title?: string | null | undefined
  whySaved?: string | null | undefined
  useTags?: readonly string[] | undefined
  styleTags?: readonly string[] | undefined
  sourceDomain?: string | null | undefined
}

interface Scorable extends SearchFields {
  processState?: ProcessState
  motionCode?: string | null
  motionIdea?: object | null
}

export function computeCompleteness(asset: Scorable,
  annotations: readonly { state: AnnotationState; rejectedAt?: unknown }[]): number {
  return (asset.title?.trim() ? 20 : 0) +
    (asset.whySaved?.trim() ? 25 : 0) +
    (annotations.some(a => a.state === 'CONFIRMED' && !a.rejectedAt) ? 30 : 0) +
    (asset.useTags?.some(t => t.trim()) || asset.styleTags?.some(t => t.trim()) ? 15 : 0) +
    (asset.processState === 'READY' || asset.motionCode?.trim() || asset.motionIdea ? 10 : 0)
}

export function inferDefaultLicense(input: {
  sourceUrl?: string | null | undefined; spaceType?: SpaceType | undefined
}): LicenseType {
  if (input.spaceType === 'PROJECT_SPACE') return 'CONFIDENTIAL'
  return input.sourceUrl?.trim() ? 'EXTERNAL_INSPIRATION' : 'INTERNAL_ORIGINAL'
}

const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' })

export function extractBasicSearchTokens(input: SearchFields): string {
  const fields = [input.title, input.whySaved, ...(input.useTags ?? []), ...(input.styleTags ?? []), input.sourceDomain]
  const tokens = new Set<string>()
  for (const { segment, isWordLike } of segmenter.segment(fields.join(' ').normalize('NFKC').toLowerCase())) {
    if (isWordLike) tokens.add(segment)
  }
  return [...tokens].join(' ')
}
