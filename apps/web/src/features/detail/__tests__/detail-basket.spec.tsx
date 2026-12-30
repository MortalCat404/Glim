import { randomUUID } from 'node:crypto'
import type { PromptConflictWarning } from '@glim/contracts'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import { playbackCoordinator } from '../../../lib/playback/coordinator.js'
import * as basketModule from '../../basket/basket-store.js'
import * as previewModule from '../reference-api.js'
import { basketStore } from '../../basket/basket-store.js'
import { ReferenceBasketDrawer } from '../../basket/ReferenceBasketDrawer.js'
import { AssetDetailDrawer } from '../AssetDetailDrawer.js'
import { AssetTombstoneView } from '../AssetTombstoneView.js'
import { ClipboardCopyFallbackDialog, copyTextWithFallback } from '../ClipboardCopyFallbackDialog.js'
import { ConflictWarnings, normalizeAvoidKey, resolveDoNotBorrow } from '../reference-ui.js'
import { ArchivedError, citeCopies, referenceApi, type AssetDetail } from '../reference-api.js'

// Vitest uses Node in this workspace. Flush the captured React layout callbacks
// explicitly and render portal contents inline to inspect the fallback controls.
const effects = vi.hoisted(() => [] as Array<() => void | (() => void)>)
vi.mock('react', async load => ({
  ...await load<typeof import('react')>(),
  useLayoutEffect: (effect: () => void | (() => void)) => { effects.push(effect) },
}))
vi.mock('@base-ui/react/dialog', async load => {
  const { Dialog } = await load<typeof import('@base-ui/react/dialog')>()
  const inline = ({ children }: { children: ReactNode }) => children
  return { Dialog: { ...Dialog, Portal: inline, Popup: inline, Backdrop: () => null } }
})

const html = (child: ReactNode) => renderToStaticMarkup(<LocaleProvider>{child}</LocaleProvider>)
const id = randomUUID()

afterEach(() => {
  effects.length = 0
  basketStore.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('detail and basket', () => {
  it('acquires the asset mutex during drawer mount, releases on cleanup, and does nothing when closed', () => {
    const enter = vi.spyOn(playbackCoordinator, 'enterDetailMutex')
    const exit = vi.spyOn(playbackCoordinator, 'exitDetailMutex')
    html(<AssetDetailDrawer asset={{ id }} onClose={() => {}} />)
    // The first effect belongs to LocaleProvider and the second to MountedDrawer.
    const cleanup = effects[1]!()
    expect(enter).toHaveBeenCalledWith(id)
    expect(playbackCoordinator.getSnapshot().detailOwnerId).toBe(id)
    if (typeof cleanup === 'function') cleanup()
    expect(exit).toHaveBeenCalledWith(id)
    expect(playbackCoordinator.getSnapshot().detailOwnerId).toBeNull()
    effects.length = 0
    html(<AssetDetailDrawer open={false} assetId={id} onClose={() => {}} />)
    expect(effects).toHaveLength(1)
  })

  it.each(['denied', 'absent'])('shows selectable dialog text on %s clipboard', async state => {
    const writeText = vi.fn(async () => { throw new Error('denied') })
    vi.stubGlobal('navigator', state === 'absent' ? {} : { clipboard: { writeText } })
    let markup = ''
    const copied = await copyTextWithFallback('A-101 <reference>', text => {
      markup = html(<ClipboardCopyFallbackDialog text={text} onClose={() => {}} />)
    })
    expect(copied).toBe(false)
    expect(markup).toContain('手动复制')
    expect(markup).toContain('⌘C')
    expect(markup).toContain('<textarea')
    expect(markup).toContain('A-101 &lt;reference&gt;')
  })

  it('avoids manual fallback on clipboard success and records a key per distinct asset', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const fallback = vi.fn()
    expect(await copyTextWithFallback('reference', fallback)).toBe(true)
    expect(writeText).toHaveBeenCalledWith('reference')
    expect(fallback).not.toHaveBeenCalled()
    const fetcher = vi.fn(async (_path: string, _init: RequestInit) => Response.json({}))
    vi.stubGlobal('fetch', fetcher)
    await citeCopies({ target: 'IMAGE_GEN', purpose: 'study', items: [id, id, randomUUID()].map(assetId => ({ assetId })) }, 'WEB_BASKET')
    const bodies = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init.body)))
    expect(bodies).toHaveLength(2)
    expect(bodies[0]).toMatchObject({ source: 'WEB_BASKET', assetId: id, target: 'IMAGE_GEN' })
    expect(bodies[0].idempotencyKey).not.toEqual(bodies[1].idempotencyKey)
  })

  it('keeps only 20 unique references and restores user-specific selections and task settings', () => {
    const memory = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => memory.get(key), setItem: (key: string, value: string) => memory.set(key, value),
    })
    basketStore.setUser('one')
    const listener = vi.fn()
    const off = basketStore.subscribe(listener)
    const row = { assetId: id, code: 'A-1' }
    basketStore.add(row)
    basketStore.add({ ...row, borrow: ['editing'], doNotBorrow: ['logo'] })
    for (let i = 2; i <= 20; i++) basketStore.add({ assetId: randomUUID(), code: 'A-' + i })
    expect(basketStore.add({ assetId: randomUUID(), code: 'A-21' })).toBe(false)
    basketStore.setTarget('CODE_AGENT')
    basketStore.setTaskDescription('Prototype')
    expect(listener).toHaveBeenCalledTimes(23)
    off()
    basketStore.setUser('two')
    expect(basketStore.getSnapshot().items).toHaveLength(0)
    basketStore.setUser('one')
    expect(basketStore.getSnapshot()).toMatchObject({ target: 'CODE_AGENT', taskDescription: 'Prototype' })
    expect(basketStore.getSnapshot().items).toHaveLength(20)
    expect(basketStore.getSnapshot().items[0]).toMatchObject({ borrow: ['editing'], doNotBorrow: ['logo'] })
    basketStore.remove(id)
    expect(basketStore.getSnapshot().items).toHaveLength(19)
  })

  it('renders gentle rhythm and style notices with one inspiration guardrail', () => {
    const warnings: PromptConflictWarning[] = [
      { code: 'RHYTHM_CONFLICT', message: 'Choose a pace', assetIds: [id] },
      { code: 'STYLE_CONFLICT', message: 'Choose a style', assetIds: [id] },
      { code: 'INSPIRATION_GUARDRAIL', message: 'Inspiration only', assetIds: [id] },
    ]
    const markup = html(<ConflictWarnings warnings={warnings} inspiration />)
    expect(markup).toContain('Choose a pace')
    expect(markup).toContain('Choose a style')
    expect(markup.match(/INSPIRATION_GUARDRAIL/g)).toHaveLength(1)
    expect(html(<ReferenceBasketDrawer open />)).toContain('引用篮')
  })

  it.each(['zh-CN', 'en'] as const)('renders one code per basket item, a preview and ordered conflict references in %s', locale => {
    vi.stubGlobal('localStorage', { getItem: () => locale })
    const second = randomUUID(), third = randomUUID(), hidden = randomUUID()
    basketStore.replace([
      { assetId: id, code: 'A-1001' },
      { assetId: second, code: 'A-1002', title: 'A-1002', mediaType: 'VIDEO' },
      { assetId: third, code: 'A-1003', title: 'Spring', mediaType: 'UI_MOTION', currentVersion: 1 },
    ])
    // SSR normally uses the empty basket snapshot.
    vi.spyOn(basketModule, 'useBasket').mockReturnValue({ ...basketStore, ...basketStore.getSnapshot() })
    vi.spyOn(previewModule, 'usePromptPreview').mockReturnValue({ key: 'preview', result: {
      prompt: 'Compose', skeleton: { source: 'A', borrow: 'B', doNotBorrow: '', purpose: 'C', outputGuidance: 'D' },
      warnings: [{ code: 'RHYTHM_CONFLICT', message: 'Pace', assetIds: [third, hidden, id] },
        { code: 'STYLE_CONFLICT', message: 'Style', assetIds: [third, second] }],
    } })
    const markup = html(<ReferenceBasketDrawer open />)
    const rows = markup.match(/<article .*?<\/article>/g) ?? []
    expect(rows).toHaveLength(3)
    rows.forEach((row, i) => expect(row.replace(/<[^>]*>/g, '').match(/A-\d+/g)).toEqual(['A-' + (1001 + i)]))
    expect(rows[2]).toContain('Spring')
    expect(rows[2]).toContain(locale === 'en' ? 'A-1003 · UI Motion' : 'A-1003 · UI 动效')
    expect(rows[2]).toContain('bitem-motion')
    expect(markup).not.toMatch(/<iframe|<textarea|<img|no-sandbox/)
    expect(markup).toContain(locale === 'en' ? 'Combined prompt preview' : '组合提示词预览')
    expect(markup).toContain('<pre class="ref-preview">Compose</pre>')
    expect(markup).toContain(locale === 'en' ? 'Affects #1, #3' : '涉及参考 ①、③')
    expect(markup).toContain(locale === 'en' ? 'Affects #2, #3' : '涉及参考 ②、③')
    expect(markup).not.toContain(hidden)
  })

  it('decodes the 410 envelope, shows the archive record and never follows another asset', async () => {
    const tombstone = { id, code: 'A-17', status: 'ARCHIVED' as const, archiveReason: 'Retired', archivedAt: new Date().toISOString() }
    const fetcher = vi.fn(async () => Response.json({
      code: 'ASSET_ARCHIVED', requestId: 'abc', message: 'Gone', details: { tombstone },
    }, { status: 410 }))
    vi.stubGlobal('fetch', fetcher)
    await expect(referenceApi('assets/' + id)).rejects.toBeInstanceOf(ArchivedError)
    expect(fetcher).toHaveBeenCalledOnce()
    const markup = html(<AssetTombstoneView tombstone={tombstone} />)
    expect(markup).toContain(tombstone.archivedAt)
    expect(markup).toContain('A-17')
    expect(markup).toContain('Retired')
    expect(markup).not.toMatch(/href=|<video|<img|<iframe/)
  })

  it('normalizes avoid keys across locales so switching language never orphans selections', () => {
    expect(normalizeAvoidKey('品牌标识')).toBe('branding')
    expect(normalizeAvoidKey('Subject')).toBe('subject')
    expect(resolveDoNotBorrow(['branding', 'palette', 'composition'], 'zh-CN')).toEqual(['品牌元素', '配色', '构图'])
    expect(resolveDoNotBorrow(['branding', 'palette', 'composition'], 'en')).toEqual(['Branding', 'Color palette', 'Composition'])
    expect(resolveDoNotBorrow(['主体形象', 'Original copy'], 'en')).toEqual(['Subject', 'Copy & type'])
  })
})

it.each(['zh-CN', 'en'] as const)('renders a single color swatch, localized tags, loop and motion labels in %s', locale => {
  vi.stubGlobal('localStorage', { getItem: () => locale })
  const now = new Date().toISOString()
  const annotation = { id: randomUUID(), assetId: id, techniqueId: randomUUID(), scopeType: 'TIME_RANGE' as const,
    startMs: 0, endMs: 500, state: 'CONFIRMED' as const, confidence: null, createdAt: now, updatedAt: now }
  const detail: AssetDetail = {
    kind: 'asset', markdownSpec: '', sameTechniqueClips: [], citations: [],
    annotationsWithTechniques: [{ annotation, domainSlug: 'editing', technique: { code: 'T-1', nameZh: '剪辑', nameEn: 'Cut' } }],
    capabilities: { canView: true, canReadMedia: true, canEdit: false, canArchive: false, canExportPrompt: false,
      canReadViaAgent: false, canSendToCloudAI: false },
    asset: {
      id, code: 'A-22', title: 'Demo', ownerId: 'me', mediaType: 'VIDEO', origin: 'TEAM', licenseType: 'COMMERCIAL', licenseInfo: null,
      processState: 'READY', processError: null, currentVersion: 1, durationMs: 1000, width: 640, height: 480,
      sha256: 'a'.repeat(64), phash: null, thumbHash: null, dominantColors: ['#445566', '#445566'],
      useTags: ['feedback'], styleTags: ['beat-sync'], sourceUrl: null, sourceDomain: null, motionCode: null,
      motionIdea: null, motionKind: null, motionParams: { durationMs: 500, delayMs: 100, easing: 'linear',
        spring: { stiffness: 20 }, displacement: { x: 1, y: 2 } }, status: 'ACTIVE', whySaved: null,
      annotations: [annotation], completeness: 80, isFeatured: false, citationCount: 0, spaceType: 'TEAM_PUBLIC',
      spaceId: null, createdAt: now, updatedAt: now,
    },
  }
  const markup = html(<AssetDetailDrawer assetId={id} initialDetail={detail} onClose={vi.fn()} />)
  expect(markup.match(/class="detail-swatch"/g)).toHaveLength(1)
  for (const label of locale === 'en' ? ['Duration', 'Delay', 'Easing', 'Spring', 'Displacement', 'Loop', 'Feedback', 'Beat-sync']
    : ['时长', '延迟', '缓动', '弹簧', '位移', '循环', '反馈交互', '卡点节奏']) expect(markup).toContain(label)
  const editable = html(<AssetDetailDrawer assetId={id} initialDetail={{ ...detail,
    capabilities: { ...detail.capabilities, canExportPrompt: true },
  }} onClose={vi.fn()} />)
  expect(editable).toContain(locale === 'en' ? 'Edit prompt' : '编辑提示词')
  expect(editable.match(/class="choice-chip"/g)).toHaveLength(5)
  // Refactored Apple Fluid Studio Inspector structure:
  expect(editable).toContain('class="sheet-grab"')
  expect(editable).toContain('class="dstage-hud"')
  expect(editable).toContain('class="dstage-tl"')
  expect(editable).toContain('class="dseg-pills"')
  expect(editable).toContain('class="dspec-grid"')
  expect(editable).toContain('class="spring-seg')
  expect(editable).toContain('class="dinsp-card"')
  expect(editable).toContain('class="dinsp-tune"')
  expect(editable).toContain('aria-expanded="false"')
  expect(editable).toContain('class="dprompt-card"')
  expect(editable).toContain('id="dprompt"')
  expect(editable).toContain('class="dside-foot"')
  expect(editable).toContain('glim-cp-btn')
  expect(editable).toContain('data-detail="1"')
  expect(editable).toContain('class="dmeta-group"')
  expect(editable).toContain('class="dcites-card"')
  // Confidential lock renders calm danger box without prompt studio footer
  expect(markup).toContain('class="dlocked-box"')
  expect(markup).not.toContain('class="dside-foot"')

  // Previous / Next asset navigation flanking arrows + narrow-screen header stepper
  const prevId = randomUUID()
  const nextId = randomUUID()
  const withNav = html(<AssetDetailDrawer assetId={id} initialDetail={detail}
    navItems={[{ id: prevId, title: 'Prev Clip' }, { id, title: 'Demo' }, { id: nextId, title: 'Next Clip' }]}
    onClose={vi.fn()} />)
  expect(withNav).toContain('class="dnav-arrow prev"')
  expect(withNav).toContain('class="dnav-arrow next"')
  expect(withNav).toContain('class="dnav-pill"')
  expect(withNav).toContain('Prev Clip (←)')
  expect(withNav).toContain('Next Clip (→)')
  const firstOnly = html(<AssetDetailDrawer assetId={id} initialDetail={detail}
    navItems={[{ id, title: 'Demo' }, { id: nextId, title: 'Next Clip' }]}
    onClose={vi.fn()} />)
  expect(firstOnly).toContain(locale === 'en' ? 'First asset' : '已是第一条')
  expect(markup).not.toContain('dnav-arrow')

  const link = { ...detail, asset: { ...detail.asset, sourceUrl: 'https://example.org/page', width: null, sha256: null } }
  const bookmark = html(<AssetDetailDrawer assetId={id} initialDetail={link} onClose={vi.fn()} />)
  expect(bookmark).toContain('rel="noopener noreferrer"')
  expect(bookmark).not.toContain('/media/')
})
