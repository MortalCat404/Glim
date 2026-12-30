import { readFileSync } from 'node:fs'
import { DOMAIN_MEDIA_APPLICABILITY, type DomainEventType, type TechniqueDto } from '@glim/contracts'
import { InfiniteQueryObserver, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { rgbaToThumbHash } from 'thumbhash'
import { describe, expect, it, vi } from 'vitest'
import { MotionSandbox, singleActiveSandbox } from '../../../components/sandbox/index.js'
import { LocaleProvider } from '../../../i18n/locale.js'
import * as viewport from '../../../lib/useMediaQuery.js'
import { authApi } from '../../../lib/api-client.js'
import { DiscoverPage } from '../../discover/DiscoverPage.js'
import type { DiscoverFeed, TechniqueDetail } from '../../search/api.js'
import { invalidateDiscovery, pendingLibraryUpdates, subscribeDomainEvents } from '../../search/useDomainEventsInvalidation.js'
import { filterTechniques, populatedDomainSlugs, techniquesById } from '../../search/useTaxonomySnapshot.js'
import { formatFacetTag, stylePresets, usePresets } from '../../search/copy.js'
import { AssetCard, bindCardShortcuts, decodeThumbHash, filmstripFrame, motionCodeQuery, type GalleryAsset } from '../AssetCard.js'
import posters from '../seed-posters.json' with { type: 'json' }
import { GalleryControls, galleryShortcut } from '../GalleryControls.js'
import { InlineSmartTagBar, toggleDrawer } from '../InlineSmartTagBar.js'
import { DOMAIN_DISPLAY_ORDER } from '../../../layouts/navigation.js'
import { applicableDomains, LibraryPage } from '../LibraryPage.js'

const pixel = new Uint8Array(8 * 8 * 4).fill(255)
const thumbHash = Buffer.from(rgbaToThumbHash(8, 8, pixel)).toString('base64')
const asset: GalleryAsset = {
  id: 'video', title: 'Station', code: 'A-2', mediaType: 'VIDEO', origin: 'TEAM', licenseType: 'COMMERCIAL',
  width: 1920, height: 1080, durationMs: 5000, processState: 'READY', currentVersion: 3,
  thumbHash, dominantColors: ['#222222'], motionCode: null, motionIdea: null, motionParams: null, motionKind: null,
  status: 'ACTIVE', whySaved: 'A quiet reveal', completeness: 80, isFeatured: true, citationCount: 2,
  spaceType: 'TEAM_PUBLIC', useTags: [], styleTags: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
}
const push: TechniqueDto = {
  id: 'push', code: 'T-1', domainId: 'camera', nameZh: '缓慢推镜', nameEn: 'Slow dolly',
  summaryZh: '相机向前移动', summaryEn: 'Move the camera', aliasesEn: ['camera moves closer'], aliasesZh: ['镜头慢慢靠近'],
  demoAssetId: null, mergedIntoId: null, status: 'ACTIVE', rhythmTags: [],
  implementationGuideZh: '保持匀速', implementationGuideEn: 'Maintain speed',
  promptSnippetZh: '缓慢向前推', promptSnippetEn: 'Dolly forward slowly',
}
const zoom = { ...push, id: 'zoom', nameZh: '变焦', summaryZh: '改变焦距' }
const render = (child: ReactNode, client = new QueryClient()) => renderToStaticMarkup(
  <LocaleProvider><QueryClientProvider client={client}>{child}</QueryClientProvider></LocaleProvider>,
)

describe('catalog presentation', () => {
  it('shows stored thumbnails, recognized posters or a styled cover without loading code at rest', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const motion: GalleryAsset = {
      ...asset, code: 'A-1001', mediaType: 'UI_MOTION', motionKind: 'CODE', thumbHash: null,
      motionParams: { easing: 'ease-out' }, motionCodeHash: posters['A-1001'][0]!,
    }
    const upload = render(<AssetCard asset={{ ...motion, sha256: 'a'.repeat(64), thumbHash }} />)
    expect(upload).toContain('/media/video/thumb_480/3')
    expect(upload).not.toContain('/seed-posters/')
    for (const motionCodeHash of posters['A-1001']) {
      const html = render(<AssetCard asset={{ ...motion, motionCodeHash }} />)
      expect(html).toContain('/seed-posters/A-1001.webp')
      expect(html).toContain('loading="lazy"')
      expect(html).toContain('decoding="async"')
      expect(html).not.toMatch(/<iframe|\/media\//)
    }
    for (const edits of [{ motionCodeHash: 'd'.repeat(64) }, { code: 'A-999' }]) {
      const custom = render(<AssetCard asset={{ ...motion, ...edits }} />)
      expect(custom).not.toMatch(/<iframe|\/seed-posters\/|\/media\//)
      expect(custom).toContain('gl-motion-start')
      expect(custom).toContain('ease-out')
      expect(custom).toContain('Station')
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('renders a custom cover image on IDEA cards when thumbHash is set, and vertical steps when no cover exists', () => {
    const baseIdea: GalleryAsset = {
      ...asset, id: 'idea-1', code: 'A-2042', mediaType: 'UI_MOTION', motionKind: 'IDEA',
      title: '收藏微交互', thumbHash: null, sha256: null,
      motionIdea: { trigger: '按住按钮', change: '轻缩并回弹', endState: '保持高亮' },
    }
    const noCover = render(<AssetCard asset={baseIdea} />)
    expect(noCover).toContain('gl-idea-card')
    expect(noCover).toContain('gl-idea-step')
    expect(noCover).toContain('收藏微交互')
    expect(noCover).toContain('按住按钮')
    expect(noCover).not.toContain('/media/idea-1/')

    const withCover = render(<AssetCard asset={{ ...baseIdea, thumbHash, currentVersion: 2 }} />)
    expect(withCover).toContain('/media/idea-1/thumb_480/2')
    expect(withCover).toContain('gl-idea-pill')
    expect(withCover).not.toContain('gl-idea-card')
  })

  it('shares a taxonomy index and caches only the hovered source until invalidation or a new revision', async () => {
    const list = [push]
    expect(techniquesById(list)).toBe(techniquesById(list))
    expect(techniquesById([...list])).not.toBe(techniquesById(list))
    const client = new QueryClient()
    const motion = { ...asset, mediaType: 'UI_MOTION', motionKind: 'CODE', motionCodeHash: 'a'.repeat(64) } as const
    const fetch = vi.fn(async () => Response.json({
      asset: { ...motion, motionCode: 'example' }, capabilities: { canExportPrompt: true },
    }))
    vi.stubGlobal('fetch', fetch)
    try {
      const options = motionCodeQuery(motion)
      expect(await client.fetchQuery(options)).toBe('example')
      expect(await client.fetchQuery(options)).toBe('example')
      expect(fetch).toHaveBeenCalledOnce()
      expect(fetch).toHaveBeenCalledWith('/api/v1/assets/video', expect.objectContaining({ cache: 'no-store' }))
      expect(client.getQueryData(options.queryKey)).toBe('example')
      await invalidateDiscovery(client, 'ASSET_CHANGED')
      await client.fetchQuery(options)
      await client.fetchQuery(motionCodeQuery({ ...motion, motionCodeHash: 'b'.repeat(64) }))
      expect(fetch).toHaveBeenCalledTimes(3)
    } finally { client.clear() }
  })

  it.each([['VIDEO', 8], ['IMAGE', 6], ['UI_MOTION', 6]] as const)('keeps all display domains stably visible alongside %s media without auto-removing them', (media, count) => {
    const expected = DOMAIN_MEDIA_APPLICABILITY[media]
    expect(applicableDomains(media)).toEqual(expected)
    expect(expected).toHaveLength(count)
    const html = render(<LibraryPage initialMedia={media} />)
    expect([...html.matchAll(/data-domain="([^"]+)"/g)].map(match => match[1])).toEqual(DOMAIN_DISPLAY_ORDER)
  })

  it('keeps media and empty-match domain orthogonal, forwards origin=SEED, and offers Show All Media in empty state', () => {
    const client = new QueryClient()
    const criteria = 'sort=featured&limit=36&mediaType=UI_MOTION&origin=SEED&domains=camera_movement'
    client.setQueryData(['search', 'library', criteria], {
      pageParams: [''],
      pages: [{ matchedTechniques: [], items: [], totalCount: 0, nextCursor: null }],
    })
    const html = render(
      <LibraryPage filters={{ media: 'UI_MOTION', origin: 'SEED', domain: 'camera_movement' }} />,
      client,
    )
    expect(html).toContain('来源: 官方种子库')
    expect(html).toContain('不限载体查看')
    expect(html).toContain('data-domain="camera_movement"')
    client.clear()
  })

  it('hides domains that have zero active techniques once taxonomy snapshot is loaded', () => {
    const client = new QueryClient()
    const taxonomy = {
      updatedAt: new Date().toISOString(),
      domains: [
        { id: 'd-motion', slug: 'motion' as const, nameZh: '动效', nameEn: 'Motion', sortOrder: 5 },
        { id: 'd-ui', slug: 'ui_component' as const, nameZh: 'UI 组件', nameEn: 'UI components', sortOrder: 8 },
        { id: 'd-art', slug: 'art_style' as const, nameZh: '画风材质', nameEn: 'Art styles', sortOrder: 9 },
      ],
      techniques: [
        { ...push, id: 't-motion', domainId: 'd-motion' },
        { ...push, id: 't-ui-dep', domainId: 'd-ui', status: 'DEPRECATED' as const },
      ],
      relations: [],
    }
    expect([...populatedDomainSlugs(taxonomy)!]).toEqual(['motion'])
    client.setQueryData(['taxonomy'], taxonomy)
    const html = render(<LibraryPage initialMedia="UI_MOTION" />, client)
    expect([...html.matchAll(/data-domain="([^"]+)"/g)].map(match => match[1])).toEqual(['motion'])
    expect(html).not.toContain('data-domain="ui_component"')
    client.clear()
  })

  it('keeps two compact rows and counts filters moved into the closed mobile popover', () => {
    const compact = vi.spyOn(viewport, 'useMediaQuery').mockReturnValue(true)
    try {
      const html = render(<LibraryPage initialDomain={applicableDomains()[0]!} initialQuery="spring" />)
      expect(html).toContain('class="gl-filter-count">2</span>')
      expect(html).toContain('gl-mobile-results')
      expect(html).toContain('gl-view-toggle')
      expect(html).toContain('gl-sort')
      expect(html).not.toMatch(/data-domain=|gl-inline-query|<kbd>V|aria-keyshortcuts="V"/)
    } finally {
      compact.mockRestore()
    }
  })

  it('toggles Pure with V, ignoring editable targets, repeats, IME and modified shortcuts', () => {
    const key = { key: 'V', ctrlKey: false, metaKey: false, altKey: false, repeat: false, defaultPrevented: false, isComposing: false }
    let pure = false
    const toggle = () => { if (galleryShortcut(key, false) === 'v') pure = !pure }
    toggle()
    const controls = render(<GalleryControls pure={pure} setPure={vi.fn()} media={undefined} setMedia={vi.fn()} />)
    expect(controls).toContain('aria-pressed="true" aria-keyshortcuts="V"')
    expect(render(<AssetCard asset={asset} pure={pure} />)).not.toContain('gl-caption')
    toggle()
    expect(render(<AssetCard asset={asset} pure={pure} />)).toContain('gl-caption')
    expect(galleryShortcut(key, true)).toBeUndefined()
    for (const state of ['ctrlKey', 'metaKey', 'isComposing', 'repeat', 'defaultPrevented']) {
      expect(galleryShortcut({ ...key, [state]: true }, false)).toBeUndefined()
    }
  })

  it('renders a stable aspect ratio, a valid ThumbHash PNG and no filmstrip request at rest', () => {
    const url = decodeThumbHash(thumbHash)
    expect(url).toMatch(/^data:image\/png;base64,iVBOR/)
    expect(decodeThumbHash('!bad')).toBeUndefined()
    const html = render(<AssetCard asset={asset} onQuickCopy={vi.fn()} onToggleBasket={vi.fn()} onToggleFavorite={vi.fn()} />)
    expect(html).toContain(url)
    expect(html).toContain('aspect-ratio:1920 / 1080')
    expect(html).toContain('/media/video/thumb_480/3 480w, /media/video/thumb_640/3 640w')
    expect(html).toContain('aria-keyshortcuts="S"')
    expect(html).toContain('aria-keyshortcuts="B"')
    expect(html).toContain('aria-keyshortcuts="C"')
    expect(html).not.toContain('filmstrip')
    const confidentialPure = render(<AssetCard asset={{ ...asset, licenseType: 'CONFIDENTIAL' }} pure />)
    expect(confidentialPure).not.toContain('gl-caption')
    expect(confidentialPure).toContain('gl-min-cap')
    expect(confidentialPure).toContain('data-license="CONFIDENTIAL"')
    expect([0, 0.25, 0.5, 0.99, 1].map(filmstripFrame)).toEqual([0, 5, 10, 19, 19])
    const css = readFileSync(new URL('../gallery.css', import.meta.url), 'utf8')
    const controls = readFileSync(new URL('../../../styles/controls.css', import.meta.url), 'utf8')
    expect(css + html + controls.match(/\.license-badge\s*\{[^}]+\}/)?.[0]).not.toMatch(/backdrop-filter/i)
    expect(css).not.toMatch(/transition:\s*(all|height|width|left|top)/)
    const zhSandbox = render(<MotionSandbox motionKind="CODE" motionCode="export default () => null"
      motionParams={{ durationMs: 240, easing: 'ease-out' }} />)
    expect(zhSandbox).toContain('只读模式')
    expect(zhSandbox).toContain('SANDBOX_ORIGIN')
    expect(zhSandbox).toContain('缓动曲线')
    const codeCard = render(<AssetCard asset={{
      ...asset, id: 'motion-1', mediaType: 'UI_MOTION', motionKind: 'CODE',
      motionCode: 'export default () => null', durationMs: null,
    }} />)
    expect(codeCard).not.toContain('gl-bl')
    expect(codeCard).toContain('交互示范')
  })

  it('opens and closes the side-by-side comparison and keeps both implementation languages', () => {
    const client = new QueryClient()
    client.setQueryData(['technique', push.id], {
      technique: push, demoAsset: null, examples: [], canManageTaxonomy: false,
      relations: [{ type: 'CONFUSABLE', target: zoom, techniqueId: push.id, relatedTechniqueId: zoom.id,
        comparisonNoteZh: '留意视差', comparisonNoteEn: null }],
    } satisfies TechniqueDetail)
    function bar(initial: 'guide' | 'compare' | null) {
      return render(<InlineSmartTagBar technique={push} techniques={[push, zoom]} domains={[]}
        onSelectTechnique={vi.fn()} {...(initial && { initialDrawer: initial })} />, client)
    }
    const open = toggleDrawer(null, 'compare')
    expect(bar(open)).toContain('留意视差')
    expect(bar(open)).toContain('改变焦距')
    expect(bar(open)).not.toContain('合并技法')
    expect(bar(toggleDrawer(open, 'compare'))).not.toContain('改变焦距')
    const guide = bar(toggleDrawer(open, 'guide'))
    expect(guide).toContain('保持匀速')
    expect(guide).toContain('Dolly forward slowly')
    client.clear()
  })

  it('finds colloquial aliases without a request, and invalidates only the affected caches', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    for (const text of ['镜头慢慢靠近', 'CAMERA MOVES', 'Ｓｌｏｗ']) {
      expect(filterTechniques([push], text)).toEqual([push])
    }
    expect(fetch).not.toHaveBeenCalled()
    const client = new QueryClient()
    for (const key of ['taxonomy', 'search', 'discover', 'session']) client.setQueryData([key], {})
    await invalidateDiscovery(client, 'ASSET_ARCHIVED')
    expect(client.getQueryState(['search'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['discover'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['taxonomy'])?.isInvalidated).toBe(false)
    await invalidateDiscovery(client, 'TAXONOMY_CHANGED')
    expect(client.getQueryState(['taxonomy'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['session'])?.isInvalidated).toBe(false)
    client.clear()
  })

  it('renders cold start or a separate 16:10 hero and 4:3 curated grid', () => {
    const client = new QueryClient()
    const page = () => render(<DiscoverPage onSearch={vi.fn()} onSelectTechnique={vi.fn()} />, client)
    const cold: DiscoverFeed = { heroAsset: null, curatedAssets: [], highFrequencyTechniques: [], recentActivity: [], coldStart: true }
    client.setQueryData(['discover'], cold)
    expect(page()).toContain('empty-state')
    client.setQueryData(['discover'], { ...cold, coldStart: false, heroAsset: asset,
      curatedAssets: [{ ...asset, id: 'other' }] })
    const html = page()
    expect(html).toContain('aspect-ratio:16 / 10')
    expect(html).toContain('aspect-ratio:4 / 3')
    expect(html).toContain(asset.whySaved)
    client.clear()
  })
})

it('accepts only invalidation hints, rechecks the session on restore and focus, and disconnects', async () => {
  const client = new QueryClient()
  client.setQueryData(['search'], { items: [asset] })
  const target = new EventTarget()
  vi.stubGlobal('window', target)
  const close = vi.fn()
  let source: { onmessage?: (event: { data: string }) => void }
  vi.stubGlobal('EventSource', class {
    close = close
    onmessage?: (event: { data: string }) => void
    constructor(url: string) { expect(url).toBe('/api/v1/events'); source = this }
  })
  const time = new Date().toISOString()
  const me = vi.spyOn(authApi, 'me').mockResolvedValue({
    id: 'member', role: 'MEMBER', name: 'Member', locale: 'en', email: 'member@example.org',
    status: 'ACTIVE', createdAt: time, updatedAt: time,
  })
  const stop = subscribeDomainEvents(client)
  try {
    const event = { id: crypto.randomUUID(), occurredAt: time, type: 'ASSET_CHANGED', resourceId: null }
    source!.onmessage?.({ data: JSON.stringify({ ...event, asset }) })
    expect(client.getQueryState(['search'])?.isInvalidated).toBe(false)
    source!.onmessage?.({ data: JSON.stringify(event) })
    expect(client.getQueryState(['search'])?.isInvalidated).toBe(true)
    target.dispatchEvent(new Event('pageshow'))
    await vi.waitFor(() => expect(client.getQueryData(['session'])).toMatchObject({ id: 'member' }))
    me.mockRejectedValueOnce(new Error('revoked'))
    target.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(client.getQueryData(['search'])).toBeUndefined())
    expect(me).toHaveBeenCalledTimes(2)
  } finally { stop(); client.clear() }
  target.dispatchEvent(new Event('focus'))
  expect(me).toHaveBeenCalledTimes(2)
  expect(close).toHaveBeenCalledOnce()
})

describe('gallery session cache', () => {
  const time = new Date().toISOString()
  const user = {
    id: 'member', role: 'MEMBER', name: 'Member', locale: 'en', email: 'member@example.org',
    status: 'ACTIVE', createdAt: time, updatedAt: time,
  } as const
  function fixture() {
    const client = new QueryClient()
    client.setQueryData(['session'], user)
    const target = Object.assign(new EventTarget(), { location: { reload: vi.fn() } })
    vi.stubGlobal('window', target)
    const source = { close: vi.fn(), onopen: vi.fn(), onerror: vi.fn(), onmessage: vi.fn() }
    vi.stubGlobal('EventSource', class { constructor() { return source } })
    const me = vi.spyOn(authApi, 'me').mockResolvedValue(user)
    const stop = subscribeDomainEvents(client)
    source.onopen()
    client.setQueryData(['search'], [asset])
    client.setQueryData(['taxonomy'], [push])
    client.setQueryData(['asset', 'motion-code'], 'cached')
    return { client, target, source, me, stop: () => { stop(); client.clear() } }
  }
  const tick = () => new Promise<void>(resolve => setImmediate(resolve))

  function deepLibrary() {
    const { client, target, source, stop, me } = fixture()
    const location = Object.assign(target.location, { pathname: '/library' })
    const viewport = Object.assign(target, { scrollY: 361 })
    const loaded = crypto.randomUUID()
    const key = ['search', 'library', 'sort=featured']
    const page = (id: string, nextCursor: string | null) => ({
      items: [{ ...asset, id }], matchedTechniques: [], nextCursor, totalCount: 3,
    })
    const fetchPage = vi.fn(async () => page(crypto.randomUUID(), null))
    const observer = new InfiniteQueryObserver(client, {
      queryKey: key, initialPageParam: '', queryFn: fetchPage, staleTime: Infinity,
      initialData: { pages: [page(crypto.randomUUID(), 'second'), page(loaded, 'third')], pageParams: ['', 'second'] },
      getNextPageParam: last => last.nextCursor,
    })
    const unsubscribe = observer.subscribe(() => {})
    const emit = (type: DomainEventType, resourceId: string | null) => source.onmessage({ data: JSON.stringify({
      id: crypto.randomUUID(), occurredAt: time, type, resourceId,
    }) })
    return { client, location, viewport, key, loaded, fetchPage, observer, emit, me, stop: () => { unsubscribe(); stop() } }
  }

  it('defers only the deep library for unseen assets and keeps page one invalidated through continuation loads', async () => {
    const { client, key, fetchPage, observer, emit, stop } = deepLibrary()
    const notify = vi.fn()
    const unsubscribe = pendingLibraryUpdates.subscribe(notify)
    try {
      const id = crypto.randomUUID()
      const other = ['search', 'library', 'sort=newest']
      client.setQueryData(other, { pages: [{ items: [{ id }] }] })
      const keys = [['discover'], ['inbox'], ['collections'], ['search', 'palette', 'a']]
      for (const key of keys) client.setQueryData(key, {})
      emit('ASSET_CHANGED', id)
      emit('ASSET_CHANGED', crypto.randomUUID())
      expect(fetchPage).not.toHaveBeenCalled()
      expect(notify).toHaveBeenCalledOnce()
      expect(pendingLibraryUpdates.getSnapshot()).toBe(true)
      for (const queryKey of [key, other, ...keys]) expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true)
      await observer.fetchNextPage()
      expect(fetchPage).toHaveBeenCalledOnce()
      expect(client.getQueryState(key)?.isInvalidated).toBe(true)
      pendingLibraryUpdates.clear()
      expect(notify).toHaveBeenCalledTimes(2)
      expect(pendingLibraryUpdates.getSnapshot()).toBe(false)
    } finally { unsubscribe(); stop() }
  })

  it.each(['loaded', 'archive', 'missing ID', 'near top', 'other route'])(
    'refetches immediately despite a pending library update (%s)', async reason => {
      const { location, viewport, loaded, fetchPage, emit, stop } = deepLibrary()
      try {
        emit('ASSET_CHANGED', crypto.randomUUID())
        expect(fetchPage).not.toHaveBeenCalled()
        if (reason === 'near top') viewport.scrollY = 360
        if (reason === 'other route') location.pathname = '/discover'
        emit(reason === 'archive' ? 'ASSET_ARCHIVED' : 'ASSET_CHANGED',
          reason === 'loaded' ? loaded : reason === 'missing ID' ? null : crypto.randomUUID())
        expect(fetchPage).toHaveBeenCalledOnce()
        expect(pendingLibraryUpdates.getSnapshot()).toBe(false)
        await tick()
      } finally { stop() }
    },
  )

  it.each(['USER_CHANGED', 'SESSION_REVOKED', 'GRANT_REVOKED', 'SPACE_CHANGED', 'SETTINGS_CHANGED'] as const)(
    'does not defer %s while a library update is pending', async type => {
      const { client, fetchPage, emit, me, stop } = deepLibrary()
      try {
        emit('ASSET_CHANGED', crypto.randomUUID())
        singleActiveSandbox.activateImmediate('preview')
        emit(type, null)
        expect(singleActiveSandbox.activeId).toBeNull()
        expect(client.getQueryData(['asset', 'motion-code'])).toBeUndefined()
        expect(pendingLibraryUpdates.getSnapshot()).toBe(false)
        expect(me).toHaveBeenCalledOnce()
        await tick()
        expect(fetchPage).toHaveBeenCalledOnce()
      } finally { stop() }
    },
  )

  it('authenticates focus without refetching healthy feeds, but refreshes on restore, error and reconnect', async () => {
    const { client, target, source, me, stop } = fixture()
    try {
      const invalidate = vi.spyOn(client, 'invalidateQueries')
      target.dispatchEvent(new Event('focus'))
      await tick()
      expect(me).toHaveBeenCalledOnce()
      expect(invalidate).not.toHaveBeenCalled()
      target.dispatchEvent(new Event('pageshow'))
      await tick()
      expect(invalidate).toHaveBeenCalledOnce()
      source.onerror()
      await tick()
      target.dispatchEvent(new Event('focus'))
      await tick()
      expect(me).toHaveBeenCalledTimes(4)
      expect(invalidate).toHaveBeenCalledTimes(3)
      source.onopen()
      expect(invalidate).toHaveBeenCalledTimes(4)
    } finally { stop() }
  })

  it('clears protected data when the session observer detects a role change before focus', () => {
    const { client, target, stop } = fixture()
    try {
      singleActiveSandbox.activateImmediate('preview')
      client.setQueryData(['session'], { ...user, role: 'CURATOR' })
      expect(singleActiveSandbox.activeId).toBeNull()
      expect(client.getQueryCache().getAll()).toHaveLength(0)
      expect(target.location.reload).toHaveBeenCalledOnce()
    } finally { stop() }
  })

  it('rechecks focus even while the previous gallery refresh is pending', async () => {
    const { client, target, me, stop } = fixture()
    let finish!: () => void
    const pending = new Promise<void>(resolve => { finish = resolve })
    try {
      vi.spyOn(client, 'invalidateQueries').mockReturnValueOnce(pending)
      target.dispatchEvent(new Event('pageshow'))
      await tick()
      target.dispatchEvent(new Event('focus'))
      await tick()
      expect(me).toHaveBeenCalledTimes(2)
    } finally { finish(); stop() }
  })

  it('does not lose a revocation behind a pending focus check', async () => {
    const { client, target, source, me, stop } = fixture()
    try {
      singleActiveSandbox.activateImmediate('preview')
      me.mockResolvedValueOnce(user).mockRejectedValueOnce(Error('revoked'))
      target.dispatchEvent(new Event('focus'))
      source.onmessage({ data: JSON.stringify({
        id: crypto.randomUUID(), occurredAt: time, resourceId: null, type: 'SESSION_REVOKED',
      }) })
      expect(singleActiveSandbox.activeId).toBeNull()
      await tick()
      expect(me).toHaveBeenCalledTimes(2)
      expect(client.getQueryCache().getAll()).toHaveLength(0)
    } finally { stop() }
  })

  it('discards all queries when a hover is denied or a different member takes over', async () => {
    const { client, target, me, stop } = fixture()
    try {
      me.mockResolvedValueOnce({ ...user, id: 'another' })
      target.dispatchEvent(new Event('focus'))
      await tick()
      expect(target.location.reload).toHaveBeenCalledOnce()
      expect(client.getQueryCache().getAll()).toHaveLength(0)
      client.setQueryData(['search'], [asset])
      vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })))
      await expect(client.fetchQuery(motionCodeQuery(asset))).rejects.toMatchObject({ status: 401 })
      expect(client.getQueryCache().getAll()).toHaveLength(0)
    } finally { stop() }
  })
})

describe('gallery pilot regressions', () => {
  it('uses canonical seeded facets for both languages and preserves custom labels', () => {
    expect(usePresets.map(tag => tag.slug)).toEqual(['feedback', 'button', 'card', 'transition', 'loading', 'camera_movement'])
    expect(stylePresets.map(tag => tag.slug)).toEqual(['restrained', 'playful', 'punchy', 'calm', 'geometric', 'beat-sync'])
    for (const { slug, zh, en } of [...usePresets, ...stylePresets]) {
      expect(formatFacetTag(slug, 'zh-CN')).toBe(zh)
      expect(formatFacetTag(slug, 'en')).toBe(en)
    }
    for (const tag of ['interaction', 'navigation', 'scroll', 'headline', 'emphasis', 'celebration', 'data', 'lighting',
      'color', 'composition', 'editing', 'typography', 'motion', 'web_interaction', 'ui_component', 'art_style', 'diagram',
      'icon', 'message', 'speed', 'deliberate', 'energetic',
      'fast', 'hard-cut', 'slow', 'smooth']) {
      expect(formatFacetTag(tag, 'zh-CN')).toMatch(/[一-龥]/)
      expect(formatFacetTag(tag, 'en')).toMatch(/^[A-Z]/)
    }
    expect(formatFacetTag('custom', 'zh-CN')).toBe('custom')
    const client = new QueryClient()
    const html = render(<LibraryPage filters={{ useTags: ['feedback'], styleTags: ['beat-sync'] }} />, client)
    expect(html).toContain('反馈交互')
    expect(html).toContain('卡点节奏')
    expect(client.getQueryCache().find({ queryKey: ['search'], exact: false })?.queryKey[2])
      .toContain('useTags=feedback&styleTags=beat-sync')
    client.clear()
  })

  it('handles hovered C/S/B in capture phase while an external filter button has focus', () => {
    class Element {
      constructor(readonly tagName: string) {}
      closest(selector: string) { return selector.includes(this.tagName.toLowerCase()) ? this : null }
    }
    const button = new Element('BUTTON')
    const doc = { activeElement: button, querySelector: vi.fn((): Element | null => null) }
    const win = { addEventListener: vi.fn(), removeEventListener: vi.fn() }
    vi.stubGlobal('HTMLElement', Element)
    vi.stubGlobal('document', doc)
    vi.stubGlobal('window', win)
    const actions = { onQuickCopy: vi.fn(), onToggleFavorite: vi.fn(), onToggleBasket: vi.fn() }
    const leave = bindCardShortcuts(asset, actions)
    const handler = win.addEventListener.mock.calls[0]![1]
    expect(win.addEventListener).toHaveBeenCalledWith('keydown', handler, true)
    for (const [key, action] of [['c', actions.onQuickCopy], ['s', actions.onToggleFavorite], ['b', actions.onToggleBasket]] as const) {
      const event = { key, target: button, preventDefault: vi.fn(), stopPropagation: vi.fn() }
      handler(event)
      expect(action).toHaveBeenCalledWith(asset.id, asset)
      expect(event.preventDefault).toHaveBeenCalledOnce()
      expect(event.stopPropagation).toHaveBeenCalledOnce()
      handler({ ...event, target: new Element('INPUT') })
      handler({ ...event, altKey: true })
      doc.querySelector.mockReturnValueOnce(new Element('DIALOG'))
      handler(event)
      expect(action).toHaveBeenCalledOnce()
    }
    leave()
    expect(win.removeEventListener).toHaveBeenCalledWith('keydown', handler, true)
  })

  it('never probes bookmark or ambiguous summary media and retains credited uploads', () => {
    const bare = { ...asset, width: null, height: null, thumbHash: null, durationMs: null }
    const link = { ...bare, sourceUrl: 'https://example.org/page', sha256: null }
    const html = render(<AssetCard asset={link} />)
    expect(html).toContain('example.org')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).not.toContain('/media/')
    expect(render(<AssetCard asset={bare} />)).not.toContain('/media/')
    expect(render(<AssetCard asset={{ ...link, sha256: 'a'.repeat(64) }} />)).toContain('/media/video/thumb_480')
  })

  it('compares just the selected relation with two visual demos', () => {
    const client = new QueryClient()
    const other = { ...zoom, id: 'other', nameZh: '横移', summaryZh: '第二段摘要' }
    client.setQueryData(['technique', push.id], {
      technique: push, demoAsset: asset, examples: [], canManageTaxonomy: true,
      relations: [zoom, other].map(target => ({ type: 'CONFUSABLE', target, comparisonNoteZh: '对比' + target.id })),
    })
    client.setQueryData(['technique', zoom.id], { demoAsset: { ...asset, id: 'zoom-demo' } })
    const html = render(<InlineSmartTagBar technique={push} techniques={[push, zoom, other]} domains={[]}
      onSelectTechnique={vi.fn()} initialDrawer="compare" />, client)
    expect(html).toContain('横移')
    expect(html).toContain('对比zoom')
    expect(html).not.toContain('第二段摘要')
    expect(html).toContain('/media/video/thumb_480')
    expect(html).toContain('/media/zoom-demo/thumb_480')
    client.clear()
  })
})
