import { randomUUID } from 'node:crypto'
import type { AnnotationDto } from '@glim/contracts'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import { AnnotationTimeline } from '../AnnotationTimeline.js'
import { inboxApi, type InboxItem } from '../api.js'
import { changes, InboxPreview, InboxSaveButton, withAnnotations } from '../InboxPage.js'
import { inboxStep, preloadNeighbors } from '../navigation.js'
import { snapRange, snapToShot } from '../snapping.js'

function fixture(): InboxItem {
  const now = new Date().toISOString()
  return {
    id: randomUUID(), title: null, ownerId: 'owner', spaceType: 'PERSONAL_DRAFT', spaceId: null, code: 'A-1',
    whySaved: 'The light', mediaType: 'VIDEO', origin: 'TEAM', licenseType: 'INTERNAL_ORIGINAL', licenseInfo: null,
    status: 'ACTIVE', processState: 'READY', processError: null, sourceUrl: 'https://example.org/source',
    sourceDomain: 'example.org', currentVersion: 2, durationMs: 5000, width: 640, height: 480,
    sha256: 'a'.repeat(64), phash: null, thumbHash: null, dominantColors: [], useTags: [], styleTags: [],
    motionCode: null, motionKind: null, motionParams: null, motionIdea: null, completeness: 35,
    isFeatured: false, citationCount: 0, createdAt: now, updatedAt: now, annotations: [], shotsMs: [1000, 3000],
  }
}

describe('inbox triage', () => {
  it.each(['zh-CN', 'en'] as const)('only offers to advance when another draft exists in %s', locale => {
    vi.stubGlobal('localStorage', { getItem: () => locale })
    const render = (hasNext: boolean) => renderToStaticMarkup(<LocaleProvider>
      <InboxSaveButton hasNext={hasNext} busy={false} onClick={vi.fn()} />
    </LocaleProvider>)
    const last = render(false)
    expect(last).toContain(locale === 'en' ? 'Save changes' : '保存更改')
    expect(last).not.toMatch(/arrow-right|下一条|Next/)
    const next = render(true)
    expect(next).toContain(locale === 'en' ? 'Save &amp; Next' : '保存并下一条')
    expect(next).toContain('arrow-right')
  })

  it('uses J/K only outside text controls, including nested editable content and composition', () => {
    class Element {
      isContentEditable = false
      constructor(private readonly tag: string) {}
      closest(selector: string) { return selector.includes(this.tag) ? this : null }
    }
    vi.stubGlobal('HTMLElement', Element)
    vi.stubGlobal('document', { activeElement: null })
    const key = (key: string, tag = 'body', isComposing = false) =>
      inboxStep({ key, target: new Element(tag), isComposing } as unknown as KeyboardEvent)
    expect(key('j')).toBe(1)
    expect(key('K')).toBe(-1)
    for (const tag of ['textarea', 'input', 'select', 'contenteditable']) expect(key('j', tag)).toBe(0)
    expect(key('j', 'body', true)).toBe(0)
    vi.stubGlobal('document', { activeElement: new Element('input') })
    expect(key('k')).toBe(0)
  })

  it('preloads exactly next and previous authorized versioned covers in order', () => {
    const sources: string[] = []
    vi.stubGlobal('Image', class {
      set src(value: string) { sources.push(value) }
      removeAttribute = vi.fn()
    })
    const prior = fixture(), next = fixture()
    prior.mediaType = 'IMAGE'
    preloadNeighbors([prior, fixture(), next, fixture()], 1)()
    expect(sources).toEqual([`/media/${next.id}/poster/2`, `/media/${prior.id}/thumb_480/2`])
  })

  it('snaps both handles, respects a custom threshold and keeps short ranges valid', () => {
    expect(snapRange(700, 3200, [1000, 3000])).toEqual({ startMs: 1000, endMs: 3000 })
    expect(snapToShot(1150, [1000], 149)).toBe(1150)
    expect(snapRange(950, 1050, [1000])).toEqual({ startMs: 950, endMs: 1050 })
  })

  it('replaces the dashed suggestion with the confirmed server result, crediting the first confirmation once', async () => {
    const item = fixture()
    const ai: AnnotationDto = { id: randomUUID(), techniqueId: randomUUID(), assetId: item.id,
      startMs: 1000, endMs: 3000, scopeType: 'TIME_RANGE', state: 'AI', confidence: 0.6,
      createdAt: item.createdAt, updatedAt: item.updatedAt }
    item.annotations.push(ai)
    const render = (asset: InboxItem) => renderToStaticMarkup(<LocaleProvider>
      <AnnotationTimeline asset={asset} techniques={[]} onAdd={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} onConfirm={vi.fn()} onReject={vi.fn()} onSeek={vi.fn()} />
    </LocaleProvider>)
    const dashed = render(item)
    expect(dashed).toContain('border-style:dashed')
    expect(dashed).toContain('拒绝')
    expect(dashed).toContain('编辑')
    expect(dashed).toContain('删除')
    const fetcher = vi.fn(async () => Response.json({ ...ai, state: 'CONFIRMED' }))
    vi.stubGlobal('fetch', fetcher)
    const confirmed = await inboxApi.confirm(item.id, ai.id)
    expect(fetcher).toHaveBeenCalledWith(`/api/v1/assets/${item.id}/annotations/${ai.id}/confirm`,
      expect.objectContaining({ method: 'POST' }))
    const updated = withAnnotations(item, [confirmed])
    expect(render(updated)).toContain('border-style:solid')
    expect(render(updated)).toContain('编辑')
    expect(render(updated)).toContain('删除')
    expect(render(updated)).not.toContain('拒绝')
    expect(updated.completeness).toBe(65)
    expect(withAnnotations(updated, [confirmed, confirmed]).completeness).toBe(65)
  })

  it('shows retry on failed media only and posts to the existing retry route without losing attribution', async () => {
    const item = fixture()
    const render = () => renderToStaticMarkup(<LocaleProvider>
      <InboxPreview asset={item} video={{ current: null }} busy={false} retry={vi.fn()} />
    </LocaleProvider>)
    expect(render()).not.toContain('重试')
    item.processState = 'FAILED'
    expect(render()).toContain('重试')
    expect(render()).toContain(item.sourceUrl)
    const fetcher = vi.fn(async () => Response.json({ assetId: item.id, processState: 'PENDING' }, { status: 202 }))
    vi.stubGlobal('fetch', fetcher)
    await inboxApi.retry(item.id)
    expect(fetcher).toHaveBeenCalledWith(`/api/v1/assets/${item.id}/retry-processing`, expect.objectContaining({ method: 'POST' }))
    expect(item.whySaved).toBe('The light')
  })
})

it('saves license and both tag sets and supports annotation PATCH and DELETE', async () => {
  const asset = fixture()
  const patch = changes(asset, { title: '', whySaved: asset.whySaved!, licenseType: 'CONFIDENTIAL',
    useTags: '反馈交互, button', styleTags: '平缓沉稳，smooth' }, 'zh-CN')
  expect(patch).toEqual({ licenseType: 'CONFIDENTIAL', useTags: ['feedback', 'button'], styleTags: ['calm', 'smooth'] })
  const annotation = { id: randomUUID(), techniqueId: randomUUID(), assetId: asset.id, scopeType: 'WHOLE',
    state: 'AI', confidence: 0.5, createdAt: asset.createdAt, updatedAt: asset.updatedAt, note: 'edited' }
  const fetcher = vi.fn(async (_url: string, options: RequestInit) =>
    options.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json(annotation))
  vi.stubGlobal('fetch', fetcher)
  expect(await inboxApi.updateAnnotation(asset.id, annotation.id, { note: 'edited' })).toEqual(annotation)
  await inboxApi.deleteAnnotation(asset.id, annotation.id)
  const path = '/api/v1/assets/' + asset.id + '/annotations/' + annotation.id
  expect(fetcher.mock.calls.map(([url, options]) => [url, options.method])).toEqual([[path, 'PATCH'], [path, 'DELETE']])
})

it('renders prototype processing skeleton, failed dashed card, and domain-prefixed timeline annotations', () => {
  vi.stubGlobal('localStorage', { getItem: () => 'zh-CN' })
  const processingItem = fixture()
  processingItem.processState = 'PROCESSING'
  const procHtml = renderToStaticMarkup(<LocaleProvider>
    <InboxPreview asset={processingItem} video={{ current: null }} busy={false} retry={vi.fn()} />
  </LocaleProvider>)
  expect(procHtml).toContain('inbox-skel-stage')
  expect(procHtml).toContain('inbox-chip-skel')

  const failedItem = fixture()
  failedItem.processState = 'FAILED'
  failedItem.processError = 'HTTP 403'
  const failedHtml = renderToStaticMarkup(<LocaleProvider>
    <InboxPreview asset={failedItem} video={{ current: null }} busy={false} retry={vi.fn()} />
  </LocaleProvider>)
  expect(failedHtml).toContain('inbox-failed-card')
  expect(failedHtml).toContain('HTTP 403')
  expect(failedHtml).toContain('打开原链接')

  const domainId = randomUUID()
  const techniqueId = randomUUID()
  const item = fixture()
  item.annotations.push({
    id: randomUUID(), techniqueId, assetId: item.id, startMs: 1500, endMs: 4000, scopeType: 'TIME_RANGE',
    state: 'AI', confidence: 0.82, createdAt: item.createdAt, updatedAt: item.updatedAt,
  })
  const tlHtml = renderToStaticMarkup(<LocaleProvider>
    <AnnotationTimeline
      asset={item}
      domains={[{ id: domainId, slug: 'camera_movement', nameZh: '运镜', nameEn: 'Camera', sortOrder: 1 }]}
      techniques={[{
        id: techniqueId, code: 'T-1', domainId, nameZh: '缓慢推镜', nameEn: 'Slow Push',
        aliasesZh: [], aliasesEn: [], summaryZh: '', summaryEn: '',
        implementationGuideZh: '', implementationGuideEn: '', promptSnippetZh: '', promptSnippetEn: '',
        rhythmTags: [], demoAssetId: null, status: 'ACTIVE', mergedIntoId: null,
      }]}
      onAdd={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} onConfirm={vi.fn()} onReject={vi.fn()} onSeek={vi.fn()}
    />
  </LocaleProvider>)
  expect(tlHtml).toContain('inbox-tl-track')
  expect(tlHtml).toContain('1.5–4.0s')
  expect(tlHtml).toContain('class="inbox-tech-dom">运镜</span>缓慢推镜')
  expect(tlHtml).toContain('AI 建议')
})
