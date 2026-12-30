import { randomUUID } from 'node:crypto'
import type { AssetSummaryDto, Locale, MyContributionsResponse, UserDto } from '@glim/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import { AppShellContext } from '../../../layouts/AppShell.js'
import { Sidebar } from '../../../layouts/Sidebar.js'
import { invalidateDiscovery } from '../../search/useDomainEventsInvalidation.js'
import { contributionKey, loadContributions } from '../api.js'
import { ContributionsPage } from '../ContributionsPage.js'

const now = '2026-12-15T10:30:00Z'
const user: UserDto = {
  id: 'me', email: 'private@example.org', name: 'Avery', status: 'ACTIVE', role: 'ADMIN', locale: 'en',
  createdAt: now, updatedAt: now,
}
const technique = { id: randomUUID(), nameEn: 'Slow dolly', nameZh: '缓慢推镜' }
const asset: AssetSummaryDto = {
  id: randomUUID(), code: 'A-420', title: 'Sunrise', whySaved: null, licenseType: 'COMMERCIAL',
  mediaType: 'IMAGE', origin: 'TEAM', spaceType: 'TEAM_PUBLIC', status: 'ACTIVE', processState: 'READY', currentVersion: 2,
  width: 960, height: 720, durationMs: null, thumbHash: null, dominantColors: [], techniqueIds: [technique.id],
  motionCode: null, motionKind: null, motionIdea: null, motionParams: null, sha256: 'a'.repeat(64),
  sourceDomain: null, sourceUrl: null, useTags: [], styleTags: [], completeness: 90, citationCount: 12,
  isFeatured: false, createdAt: now, updatedAt: now,
}
const bookmark = { ...asset, id: randomUUID(), code: 'A-421', title: null, sha256: null, width: null,
  height: null, sourceUrl: 'https://example.org/study', sourceDomain: 'example.org' }
const citation = {
  actorName: 'Sam', agentClientName: null, assetId: asset.id, assetCode: asset.code,
  assetTitle: asset.title, createdAt: now, target: null,
}
const data: MyContributionsResponse = {
  stats: { publishedCount: 3, totalCitations: 36, weeklyCitations: 4, inboxPendingCount: 6, staleInboxCount: 2 },
  assets: [asset, bookmark, { ...asset, id: randomUUID(), code: 'A-422', title: 'Float', mediaType: 'UI_MOTION',
    motionKind: 'CODE', motionCode: 'export default () => null' }],
  recentCitations: [
    { ...citation, id: randomUUID(), source: 'MCP_AGENT', agentClientName: 'Studio' },
    { ...citation, id: randomUUID(), source: 'WEB_COPY', target: 'CODE_AGENT' },
    { ...citation, id: randomUUID(), source: 'WEB_BASKET' },
    { ...citation, id: randomUUID(), source: 'COLLECTION', assetId: bookmark.id, assetCode: bookmark.code, assetTitle: null },
  ],
}

function render(locale: Locale, response: MyContributionsResponse, sidebar?: 'full' | 'rail') {
  vi.stubGlobal('localStorage', { getItem: () => locale })
  vi.stubGlobal('window', { location: { origin: 'https://glim.example.org' } })
  const history = createMemoryHistory({ initialEntries: ['/me'] })
  const router = createRouter({ routeTree: createRootRoute(), history })
  const client = new QueryClient()
  client.setQueryData(contributionKey(user.id, 'citations'), response)
  client.setQueryData(['taxonomy'], { techniques: [technique] })
  const shell = { user, openAssetDetail: vi.fn(), openCapture: vi.fn(), openSearch: vi.fn(),
    openBasket: vi.fn(), onSelectTechnique: vi.fn(), onSearch: vi.fn() }
  try {
    return renderToStaticMarkup(<RouterContextProvider router={router}>
      <LocaleProvider><QueryClientProvider client={client}>
        <AppShellContext.Provider value={shell}>
          {sidebar ? <Sidebar user={user} mode={sidebar} onToggle={vi.fn()} onNavigate={vi.fn()}
            onOpenShortcuts={vi.fn()} /> : <ContributionsPage />}
        </AppShellContext.Provider>
      </QueryClientProvider></LocaleProvider>
    </RouterContextProvider>)
  } finally {
    history.destroy()
    client.clear()
  }
}

describe('my contributions', () => {
  it('places the active Star link before Agent grants in the full sidebar and marks Workspace active in rail mode', () => {
    const fullHtml = render('en', data, 'full')
    expect(fullHtml).toContain('aria-label="My Contributions"')
    expect(fullHtml).toMatch(/aria-current="page"[^>]*aria-label="My Contributions"|aria-label="My Contributions"[^>]*aria-current="page"/)
    expect(fullHtml).toContain('lucide-star')
    expect(fullHtml.indexOf('href="/me"')).toBeGreaterThan(-1)
    expect(fullHtml.indexOf('href="/me"')).toBeLessThan(fullHtml.indexOf('href="/agents"'))

    const railHtml = render('en', data, 'rail')
    expect(railHtml).toContain('aria-label="Workspace"')
    expect(railHtml).toMatch(/class="nav-link is-active"[^>]*aria-label="Workspace"|aria-label="Workspace"[^>]*class="nav-link is-active"/)
  })

  it('uses standard cards, shortcuts, compact motion and direct bookmarks without a media request', () => {
    const html = render('en', data)
    for (const value of ['Avery', 'Admin', 'Published Assets', 'Total Citations', 'Citations (7d)', '+4',
      'Inbox Pending', 'href="/inbox"', 'Most cited', 'data-value="citations"', 'Standard', 'Gallery', 'Slow dolly',
      '/media/' + asset.id + '/thumb_480/2', 'data-compact="true"', bookmark.sourceUrl,
      'data-interactive="true"', 'glim-cp-btn', 'glim-bm-btn', 'aria-keyshortcuts="S"', 'aria-keyshortcuts="B"', 'aria-keyshortcuts="C"', 'aria-keyshortcuts="V"']) {
      expect(html).toContain(value)
    }
    expect(html).not.toContain('/media/' + bookmark.id)
    expect(html).not.toContain(user.email)
    expect(html.match(/class="gl-card"/g)).toHaveLength(3)
  })

  it.each([
    ['en', ['Citation Feed', '2 drafts unreviewed for 7+ days', 'Sam’s Studio', 'cited “Sunrise”',
      'copied the prompt for “Sunrise” (Code agent)', 'added “Sunrise” to the reference basket', 'saved #A-421 to a collection']],
    ['zh-CN', ['我的贡献与被引用', '按引用次数', '简约看图', '引用动态', '有 2 条草稿超过 7 天未整理',
      'Sam 的 Studio', '引用了「Sunrise」', '复制了「Sunrise」的提示词，用于编程助手', '将「Sunrise」加入引用篮', '将#A-421收入合集']],
  ] as const)('renders all four sources, localized targets, codes and dates in %s', (locale, phrases) => {
    const html = render(locale, data)
    for (const phrase of phrases) expect(html).toContain(phrase)
    expect(html).toContain('<code>#A-420</code>')
    expect(html.match(/<time /g)).toHaveLength(4)
    expect(html).not.toMatch(/MCP_AGENT|WEB_COPY|WEB_BASKET|CODE_AGENT/)
  })

  it('explains both empty states and offers inbox review only for pending drafts', () => {
    const empty = { assets: [], recentCitations: [], stats: { publishedCount: 0, totalCitations: 0,
      weeklyCitations: 0, inboxPendingCount: 0, staleInboxCount: 0 } }
    const html = render('en', empty)
    expect(html).toContain('No published assets yet')
    expect(html).toContain('When teammates or agents')
    expect(html).toContain('Capture')
    expect(html).not.toMatch(/Review inbox|unreviewed|\+0/)
    expect(render('en', { ...empty, stats: { ...empty.stats, inboxPendingCount: 1 } })).toContain('Review inbox')
  })

  it('loads each server sort without caching and validates the private response', async () => {
    const fetcher = vi.fn().mockImplementation(async () => Response.json(data))
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal
    for (const sort of ['citations', 'newest'] as const) {
      expect(await loadContributions(sort, signal)).toEqual(data)
      expect(fetcher).toHaveBeenLastCalledWith('/api/v1/me/contributions?sort=' + sort,
        expect.objectContaining({ method: 'GET', cache: 'no-store', credentials: 'same-origin', signal }))
    }
    fetcher.mockResolvedValueOnce(Response.json({ ...data, recentCitations: [{ ...data.recentCitations[0], email: 'private' }] }))
    await expect(loadContributions('citations', signal)).rejects.toThrow()
  })

  it.each(['ASSET_CHANGED', 'CITATION_RECORDED'] as const)('invalidates both sorts on %s', async type => {
    const client = new QueryClient()
    const keys = [contributionKey(user.id, 'citations'), contributionKey(user.id, 'newest')]
    for (const key of keys) client.setQueryData(key, data)
    await invalidateDiscovery(client, type)
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
    expect(client.getQueryData(contributionKey('other', 'citations'))).toBeUndefined()
    client.clear()
  })
})
