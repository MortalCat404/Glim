import { randomUUID } from 'node:crypto'
import type { TaxonomyCurationWorkspaceResponse, TechniqueDto } from '@glim/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'

vi.mock('@base-ui/react/dialog', async load => {
  const { Dialog } = await load<typeof import('@base-ui/react/dialog')>()
  const inline = ({ children }: { children: ReactNode }) => children
  return { Dialog: { ...Dialog, Portal: inline, Popup: inline, Backdrop: () => null } }
})
import { AdminPage } from '../../admin/AdminPage.js'
import * as basketModule from '../../basket/basket-store.js'
import { basketStore } from '../../basket/basket-store.js'
import { ReferenceBasketDrawer } from '../../basket/ReferenceBasketDrawer.js'
import { deriveAutoTitle, evaluateEasingCurve, extractSpecsFromCode } from '../../capture/motion-parser.js'
import { InlineSmartTagBar } from '../../library/InlineSmartTagBar.js'
import type { TechniqueDetail } from '../../search/api.js'
import { canPromoteAsDemo } from '../api.js'
import { findSimilarTechniquesInList } from '../similarity.js'
import { TechniquePicker } from '../TechniquePicker.js'

function render(child: ReactNode, locale: 'zh-CN' | 'en' = 'en', client = new QueryClient()) {
  vi.stubGlobal('localStorage', { getItem: () => locale })
  return renderToStaticMarkup(
    <LocaleProvider>
      <QueryClientProvider client={client}>{child}</QueryClientProvider>
    </LocaleProvider>,
  )
}

const domainId = randomUUID()
const now = new Date().toISOString()

function makeTech(overrides: Partial<TechniqueDto>): TechniqueDto {
  return {
    id: randomUUID(),
    code: 'T-1',
    domainId,
    nameZh: '弹簧回弹',
    nameEn: 'Spring Bounce',
    aliasesZh: ['微弹', '回弹', '轻弹', '弹簧动效', '物理回弹'],
    aliasesEn: ['micro spring'],
    summaryZh: '用于按钮和卡片的微阻尼物理反馈',
    summaryEn: 'Tactile spring feedback for buttons and cards',
    implementationGuideZh: '使用 spring(380, 18)',
    implementationGuideEn: 'Use spring stiffness 380 damping 18',
    promptSnippetZh: '按钮按压后轻柔弹簧回弹',
    promptSnippetEn: 'Soft spring rebound on press',
    rhythmTags: ['playful'],
    demoAssetId: null,
    status: 'ACTIVE',
    mergedIntoId: null,
    ...overrides,
  }
}

describe('capture motion parser & curve evaluator', () => {
  it('extracts spring, duration, easing, and hover/tap scale specs from TSX code', () => {
    const code = `
      <motion.button
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.92 }}
        transition={{ type: 'spring', stiffness: 380, damping: 18, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      />
    `
    const res = extractSpecsFromCode(code)
    expect(res.params.spring).toEqual({ stiffness: 380, damping: 18 })
    expect(res.params.durationMs).toBe(350)
    expect(res.params.easing).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
    expect(res.specPoints.join('\n')).toContain('stiffness 380, damping 18')
    expect(res.specPoints.join('\n')).toContain('hover 1.06x, tap 0.92x')
    expect(res.askAi).toContain('prefers-reduced-motion')
  })

  it('evaluates bezier, backOut, and damped spring curves accurately and flags invalid expressions', () => {
    expect(evaluateEasingCurve('cubic-bezier(0.22, 1, 0.36, 1)')).toMatchObject({ valid: true, path: expect.stringMatching(/^M/) })
    expect(evaluateEasingCurve('backOut')).toMatchObject({ valid: true, path: expect.stringMatching(/^M/) })
    expect(evaluateEasingCurve('spring(380, 18, 1)')).toMatchObject({ valid: true, path: expect.stringMatching(/^M/) })
    expect(evaluateEasingCurve('linear')).toMatchObject({ valid: true, path: expect.stringMatching(/^M/) })
    expect(evaluateEasingCurve('cubic-bezier(2, 0, 1, 1)')).toEqual({ valid: false })
    expect(evaluateEasingCurve('not-a-curve()')).toEqual({ valid: false })
    expect(deriveAutoTitle('https://example.org/showcase/spring_button-demo.mp4')).toBe('spring button demo')
  })
})

describe('taxonomy promotion & curation studio', () => {
  it('enforces strict team-public non-confidential demo promotion policy and tiered similarity without letter-bag collisions', () => {
    expect(canPromoteAsDemo({ status: 'ACTIVE', spaceType: 'TEAM_PUBLIC', licenseType: 'INTERNAL_ORIGINAL' })).toBe(true)
    expect(canPromoteAsDemo({ status: 'ACTIVE', spaceType: 'TEAM_PUBLIC', licenseType: 'CONFIDENTIAL' })).toBe(false)
    expect(canPromoteAsDemo({ status: 'ACTIVE', spaceType: 'PERSONAL_DRAFT', licenseType: 'INTERNAL_ORIGINAL' })).toBe(false)
    expect(canPromoteAsDemo({ status: 'ACTIVE', spaceType: 'PROJECT_SPACE', licenseType: 'INTERNAL_ORIGINAL' })).toBe(false)
    expect(canPromoteAsDemo({ status: 'ARCHIVED', spaceType: 'TEAM_PUBLIC', licenseType: 'INTERNAL_ORIGINAL' })).toBe(false)

    const rembrandt = makeTech({ code: 'T-10', nameZh: '伦勃朗光', nameEn: 'Rembrandt Lighting', aliasesZh: [], aliasesEn: [] })
    const stagger = makeTech({ code: 'T-11', nameZh: '错峰入场', nameEn: 'Stagger Reveal', aliasesZh: [], aliasesEn: [] })
    const hits = findSimilarTechniquesInList([rembrandt, stagger], { query: 'Stagger' })
    expect(hits.map(h => h.technique.code)).toEqual(['T-11'])
  })

  it('renders promoted demo badge, compact 4+N aliases, distinct copy actions, and curator Edit button on Smart Tag Bar', () => {
    const tech = makeTech({})
    const demoId = randomUUID()
    const client = new QueryClient()
    const detail: TechniqueDetail = {
      technique: { ...tech, demoAssetId: demoId },
      relations: [],
      examples: [],
      canManageTaxonomy: true,
      demoAsset: {
        id: demoId, code: 'A-42', title: 'Spring Pill', whySaved: 'Clean bounce', mediaType: 'UI_MOTION',
        origin: 'TEAM', licenseType: 'INTERNAL_ORIGINAL', spaceType: 'TEAM_PUBLIC', status: 'ACTIVE',
        processState: 'READY', currentVersion: 1, width: null, height: null, durationMs: null,
        thumbHash: null, dominantColors: [], motionKind: 'CODE', motionCode: null, motionIdea: null,
        motionParams: null, useTags: [], styleTags: [], isFeatured: false, citationCount: 0,
        completeness: 90, createdAt: now, updatedAt: now,
      },
    }
    client.setQueryData(['technique', tech.id], detail)
    const html = render(
      <InlineSmartTagBar
        initialDrawer="guide"
        technique={tech}
        techniques={[tech]}
        domains={[{ id: domainId, slug: 'motion', nameZh: '动态图形', nameEn: 'Motion', sortOrder: 1 }]}
        onSelectTechnique={vi.fn()}
      />,
      'en',
      client,
    )
    expect(html).toContain('Demo #A-42')
    expect(html).toContain('+2')
    expect(html).toContain('When to use it')
    expect(html).toContain('How to ask an AI')
    expect(html).toContain('Copy one-liner')
    expect(html).toContain('Copy full spec')
    expect(html).toContain('Edit')
    client.clear()
  })

  it('renders single-column Curation Desk for curators with 4 signal cards and dynamic Merge CTA on duplicate proposals', () => {
    const existing = makeTech({ code: 'T-12', nameZh: '微阻尼弹簧', nameEn: 'Micro Spring' })
    const proposal = makeTech({ code: 'T-99', nameZh: '微阻尼弹跳', nameEn: 'Micro Spring Bounce', status: 'PROPOSED' })
    const workspace: TaxonomyCurationWorkspaceResponse = {
      health: { pendingCount: 1, activeCount: 12, deprecatedCount: 1, promotedDemoCount: 4, aliasCount: 28, zeroAssetActiveCount: 2 },
      pendingProposals: [{
        technique: proposal,
        proposedByName: 'Alice',
        demoAsset: null,
        declineReason: null,
        createdAt: now,
        updatedAt: now,
        similarMatches: [{ tier: 'HIGH', score: 0.88, reason: 'SUBSTRING', matchedTerm: 'Micro Spring', technique: existing }],
      }],
      resolvedProposals: [],
      techniques: [{
        technique: existing, confirmedAssetCount: 3, annotationCount: 3, confusableCount: 0, demoAsset: null, updatedAt: now,
      }],
    }
    const client = new QueryClient()
    client.setQueryData(['taxonomy', 'curation'], workspace)
    client.setQueryData(['taxonomy'], {
      updatedAt: now,
      domains: [{ id: domainId, slug: 'motion', nameZh: '动态图形', nameEn: 'Motion', sortOrder: 1 }],
      techniques: [existing],
      relations: [],
    })
    const html = render(<AdminPage currentUserId="curator-1" role="CURATOR" />, 'en', client)
    expect(html).toContain('admin-layout--single')
    expect(html).not.toContain('admin-side-nav')
    expect(html).toContain('Pending Proposals')
    expect(html).toContain('Promoted Team Demos')
    expect(html).toContain('Merge into &quot;Micro Spring&quot;')
    expect(html).toContain('Approve as distinct')
    expect(html).toContain('cur-compare-grid')
    client.clear()
  })

  it('renders accessible combobox markup for TechniquePicker and strips confidential assets from basket share links', () => {
    const tech = makeTech({})
    const pickerHtml = render(
      <TechniquePicker techniques={[tech]} value="" onChange={vi.fn()} onPropose={vi.fn()} />,
      'en',
    )
    expect(pickerHtml).toContain('role="combobox"')

    const pubId = randomUUID()
    const confId = randomUUID()
    basketStore.replace([
      { assetId: pubId, code: 'A-10', licenseType: 'INTERNAL_ORIGINAL' },
      { assetId: confId, code: 'A-11', licenseType: 'CONFIDENTIAL' },
    ])
    vi.spyOn(basketModule, 'useBasket').mockReturnValue({ ...basketStore, ...basketStore.getSnapshot() })
    const basketHtml = render(<ReferenceBasketDrawer open />, 'en')
    expect(basketHtml).toContain('/library?pick=A-10')
    expect(basketHtml).not.toContain('pick=A-10,A-11')
    expect(basketHtml).not.toContain('pick=A-11')
    expect(basketHtml).toContain('1 confidential reference(s) excluded from share link.')
    basketStore.clear()
    vi.restoreAllMocks()
  })
})
