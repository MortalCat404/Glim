import { createHash } from 'node:crypto'
import { DomainSlugSchema, type DomainSlug } from '@glim/contracts'

// UUIDv5 in the URL namespace. Identity depends on the published code, never the
// translated labels, position in a list, or the host importing the catalog.
export function seedId(key: string) {
  const digest = createHash('sha1').update(Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex'))
    .update(`https://glim.invalid/seed/public/${key}`).digest()
  digest[6] = (digest[6]! & 15) | 0x50
  digest[8] = (digest[8]! & 63) | 0x80
  const h = digest.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

const names: Record<DomainSlug, [string, string]> = {
  motion: ['动态图形', 'Motion graphics'],
  web_interaction: ['网页交互', 'Web & LP effects'],
  camera_movement: ['运镜与剪辑', 'Camera & editing'],
  lighting: ['摄影光色', 'Photo & lighting'],
  art_style: ['画风材质', 'Art styles & shaders'],
  diagram: ['图解图表', 'Diagrams & charts'],
  composition: ['构图', 'Composition'],
  color: ['色彩', 'Color'],
  editing: ['剪辑', 'Editing'],
  typography: ['排版', 'Typography'],
  ui_component: ['UI 组件', 'UI components'],
}

const sortOrders: Record<DomainSlug, number> = {
  motion: 1,
  web_interaction: 2,
  camera_movement: 3,
  lighting: 4,
  art_style: 5,
  diagram: 6,
  composition: 7,
  color: 8,
  editing: 9,
  typography: 10,
  ui_component: 11,
}

export const PUBLIC_DOMAINS = DomainSlugSchema.options.map((slug, index) => ({
  slug,
  id: `be16a197-b268-4599-8530-${String(index + 1).padStart(12, '0')}`,
  nameZh: names[slug][0],
  nameEn: names[slug][1],
  sortOrder: sortOrders[slug],
}))

export const MOTION_PROMPT = {
  project: 'Motion Prompt',
  license: 'MIT',
  copyright: 'Copyright (c) 2026 Shohei Ohtaki',
  url: 'https://github.com/showheyohtaki/motion-prompt',
} as const

export type Comparison = [number, number, string, string]

// The four bilingual pairs are names, visual intent, instructions and prompt.
// Keep aliases as phrases, including colloquial queries that omit the technique name.
export function techniqueCategory(domainSlug: DomainSlug) {
  const domainId = PUBLIC_DOMAINS.find(d => d.slug === domainSlug)!.id
  return (
    number: number, source: string | [string, string] | null, nameZh: string, nameEn: string,
    zh: string, en: string, rhythm: string,
    summaryZh: string, summaryEn: string,
    implementationGuideZh: string, implementationGuideEn: string,
    promptSnippetZh: string, promptSnippetEn: string,
  ) => {
    const code = `T-${number}`
    return {
      id: seedId(code), code, domainId, domainSlug, nameZh, nameEn,
      aliasesZh: zh.split('|'), aliasesEn: en.split('|'), rhythmTags: rhythm.split(' '),
      summaryZh, summaryEn, implementationGuideZh, implementationGuideEn, promptSnippetZh, promptSnippetEn,
      upstreamAttribution: source ? {
        ...MOTION_PROMPT, ...(typeof source === 'string' ? { id: source } : { id: source[0], additionalId: source[1] }),
      } : 'Glim Original (Apache-2.0)' as const,
    }
  }
}

export type PublicTechniqueSeed = ReturnType<ReturnType<typeof techniqueCategory>>
