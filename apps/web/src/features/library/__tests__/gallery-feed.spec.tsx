import { readFileSync } from 'node:fs'
import { InfiniteQueryObserver, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Virtualizer, type VirtualItem } from '@tanstack/react-virtual'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import { galleryCache, type GalleryAsset, type SearchPage } from '../../search/api.js'
import { AssetCard } from '../AssetCard.js'
import { aboveViewport, canPrefetch, galleryLayout, librarySearchPath, needsNextPage, overscanRows, reserveTextSlot } from '../gallery-feed.js'
import { LibraryPage } from '../LibraryPage.js'
import posters from '../seed-posters.json' with { type: 'json' }

const motion: GalleryAsset = {
  id: 'moving', code: 'A-1001', title: 'Ripple', whySaved: 'Hover', mediaType: 'UI_MOTION', origin: 'SEED', motionKind: 'CODE',
  width: null, height: null, thumbHash: null, durationMs: null, processState: 'READY', currentVersion: 1,
  licenseType: 'INTERNAL_ORIGINAL', status: 'ACTIVE', spaceType: 'TEAM_PUBLIC', completeness: 90, isFeatured: true,
  motionCode: null, motionCodeHash: posters['A-1001'][0]!, motionParams: null, motionIdea: null, dominantColors: [],
  useTags: [], styleTags: [], citationCount: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
}
const criteria = 'sort=featured&limit=36'
const key = ['search', 'library', criteria]

function render(child: ReactNode, client = new QueryClient()) {
  return renderToStaticMarkup(<LocaleProvider><QueryClientProvider client={client}>{child}</QueryClientProvider></LocaleProvider>)
}

describe('Library continuation', () => {
  it('uses the four-row threshold or a short gallery, even far from the final index', () => {
    expect(needsNextPage(51, 72, 5, 3240, 2160)).toBe(false)
    expect(needsNextPage(52, 72, 5, 3240, 2160)).toBe(true)
    expect(needsNextPage(5, 72, 5, 3239, 2160)).toBe(true)
    expect(needsNextPage(31, 36, 1, 3000, 800)).toBe(false)
    expect(needsNextPage(32, 36, 1, 3000, 800)).toBe(true)
    expect(librarySearchPath(criteria, '')).toBe('/search?' + criteria)
    expect(librarySearchPath(criteria, '36')).toBe('/search?' + criteria + '&cursor=36&includeTotal=0')
  })

  it('stops on a failed cursor and resumes only with manual retry, retaining page one', async () => {
    // The static render attaches another observer. Inspect the existing feed
    // state without simulating a navigation away and back to a stale query.
    const client = new QueryClient({ defaultOptions: { queries: { refetchOnMount: false } } })
    const first: SearchPage = { items: [motion], nextCursor: '1', totalCount: 2, matchedTechniques: [] }
    const last: SearchPage = { ...first, items: [{ ...motion, id: 'second' }], nextCursor: null, totalCount: null }
    const fetchPage = vi.fn().mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(last)
    const observer = new InfiniteQueryObserver(client, {
      ...galleryCache, queryKey: key, initialPageParam: '', queryFn: ({ pageParam }): Promise<SearchPage> => fetchPage(pageParam),
      getNextPageParam: page => page.nextCursor,
    })
    const unsubscribe = observer.subscribe(() => {})
    try {
      expect(canPrefetch(observer.getCurrentResult())).toBe(false)
      await observer.refetch()
      expect(canPrefetch(observer.getCurrentResult())).toBe(true)
      const next = observer.fetchNextPage({ cancelRefetch: false })
      expect(canPrefetch(observer.getCurrentResult())).toBe(false)
      const duplicate = observer.fetchNextPage({ cancelRefetch: false })
      const failed = await next
      expect((await duplicate).isFetchNextPageError).toBe(true)
      expect(failed.isFetchNextPageError).toBe(true)
      expect(failed.hasNextPage).toBe(true)
      expect(failed.data?.pages).toEqual([first])
      expect(canPrefetch(failed)).toBe(false)
      expect(fetchPage).toHaveBeenCalledTimes(2)
      const error = render(<LibraryPage />, client)
      expect(error).toContain('gl-masonry')
      expect(error).toContain('class="gl-feed-error" role="alert"')
      expect(error).toContain('重试')
      const retried = await observer.fetchNextPage({ cancelRefetch: false })
      expect(canPrefetch(retried)).toBe(false)
      expect(retried.data?.pages).toEqual([first, last])
      expect(fetchPage.mock.calls).toEqual([[''], ['1'], ['1']])
      const html = render(<LibraryPage />, client)
      expect(html).toContain('2 条灵感')
      expect(html).toContain('已展示全部 2 条素材')
      expect(html).toContain('aria-live="polite"')
      expect(html).not.toContain('gl-skeleton')
    } finally { unsubscribe(); client.clear() }
  })

  it('shows accessible initial loading and deterministic masonry placeholders', () => {
    const html = render(<LibraryPage />)
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('正在加载')
    expect(html).toContain('aria-hidden="true" class="gl-skeleton"')
    const mixed = galleryLayout(1350, false)
    expect(mixed.lanes).toBe(5)
    const cells: VirtualItem[] = Array.from({ length: 5 }, (_, lane) => ({
      index: lane, key: lane, lane, start: 150, size: 300 + lane, end: 450 + lane,
    }))
    const placeholders = mixed.skeletons(cells, 150)
    expect(placeholders).toHaveLength(10)
    expect(new Set(placeholders.map(p => p.height)).size).toBe(4)
    for (const cell of cells) {
      const first = placeholders[cell.lane]!
      expect(first.top).toBe(cell.end - 150 + mixed.gap)
      expect(first.left).toBe(cell.lane * (mixed.size + mixed.gap))
      expect(placeholders[cell.lane + 5]!.top).toBe(first.top + first.height + 58 + mixed.gap)
    }
    for (const media of ['VIDEO', 'UI_MOTION'] as const) {
      const layout = galleryLayout(1700, true, media)
      expect(layout.fixedRatio).toBeUndefined()
      const heights = layout.skeletons([], 150).map(p => p.height)
      expect(new Set(heights)).toEqual(new Set([layout.estimate(motion)]))
      // Natural dimensions are honored instead of forcibly cropping tall/portrait items.
      expect(layout.estimate({ width: 900, height: 1600 })).toBeGreaterThan(layout.estimate({ width: 1600, height: 900 }))
    }
  })
})

describe('bidirectional masonry', () => {
  it('keeps mixed-ratio positions through recycling, compensating only cards entirely above the viewport', () => {
    const layout = galleryLayout(1344, false)
    const dimensions = [{ width: 4, height: 5 }, { width: 16, height: 9 }, motion]
    const list = new Virtualizer({
      count: 180, lanes: layout.lanes, gap: layout.gap, overscan: overscanRows,
      getScrollElement: () => null, initialRect: { width: 1400, height: 900 }, scrollMargin: 240,
      estimateSize: i => layout.estimate(dimensions[i % 3]!),
      observeElementOffset: vi.fn(), observeElementRect: vi.fn(), scrollToFn: vi.fn(),
    })
    list.shouldAdjustScrollPositionOnItemSizeChange = aboveViewport
    list.scrollOffset = 2300
    const before = list.getVirtualItems()
    list.scrollOffset = 8000
    expect(list.getVirtualItems()[0]!.index).toBeGreaterThan(before.at(-1)!.index)
    list.scrollDirection = 'backward'
    list.scrollOffset = 2300
    expect(list.getVirtualItems()).toEqual(before)
    expect(aboveViewport(before[0]!, 8, list)).toBe(true)
    expect(aboveViewport(before.find(c => c.start < 2300 && c.end > 2300)!, -8, list)).toBe(false)
    expect(aboveViewport(before.at(-1)!, 8, list)).toBe(false)
    const changed = before[0]!
    const anchor = before.find(c => c.lane === changed.lane && c.end >= 2300)!
    const distance = anchor.start - list.scrollOffset
    list.resizeItem(changed.index, changed.size + 8)
    expect(list.scrollOffset).toBe(2308)
    expect(list.getVirtualItems().find(c => c.key === anchor.key)!.start - list.scrollOffset).toBe(distance)
    const css = readFileSync(new URL('../gallery.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.gl-caption\s*\{[^}]*height: 58px/)
    expect(css).not.toMatch(/backdrop-filter|background-position/)
    expect(css).toMatch(/prefers-reduced-motion: no-preference[^}]+gl-pulse/)
  })

  it.each([false, true])('bounds 4K desktop elements including skeletons and one open toolbar (pure=%s)', pure => {
    const layout = galleryLayout(3840 - 244 - 56, pure)
    const actions = { onSelectAsset: vi.fn(), onQuickCopy: vi.fn(), onToggleBasket: vi.fn(), onToggleFavorite: vi.fn() }
    for (const asset of [
      motion, { ...motion, motionCodeHash: null },
      { ...motion, mediaType: 'VIDEO' as const, motionKind: null, durationMs: 5000, width: 1920, height: 1080 },
      { ...motion, motionKind: 'IDEA' as const, motionIdea: { trigger: 'Tap', change: 'Bounce', endState: 'Settle' } },
      { ...motion, mediaType: 'IMAGE' as const, motionKind: null, sourceUrl: 'https://example.org/page' },
    ]) {
      const list = new Virtualizer({
        count: 266, lanes: layout.lanes, gap: layout.gap, overscan: overscanRows,
        getScrollElement: () => null, initialRect: { width: 3840, height: 2160 }, scrollMargin: 230,
        estimateSize: () => layout.estimate(asset),
        observeElementOffset: vi.fn(), observeElementRect: vi.fn(), scrollToFn: vi.fn(),
      })
      expect(layout.lanes).toBe(5)
      function elements(deferActions: boolean) {
        const html = render(<div className="gl-cell"><AssetCard asset={asset} pure={pure}
          {...actions} deferActions={deferActions} /></div>)
        return [...html.matchAll(/<[a-z][^>]*>/gi)].length
      }
      const resting = elements(true)
      const extras = elements(false) - resting + layout.lanes * 2
      let peak = 0
      for (let y = 0; y <= 2160 * 5; y += 15) {
        list.scrollOffset = y
        const count = list.getVirtualItems().reduce((total, cell) =>
          total + (reserveTextSlot(asset, cell.index, list.range) ? 1 : resting), extras)
        peak = Math.max(peak, count)
      }
      expect(peak).toBeLessThan(1000)
    }
  })
})
