import { randomUUID } from 'node:crypto'
import type { UserDto } from '@glim/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../i18n/locale.js'
import { AppShellContext } from '../../layouts/AppShell.js'
import { validateFilters } from '../../layouts/navigation.js'
import { WorkspacePage } from '../WorkspacePage.js'

const user: UserDto = {
  id: 'me', email: 'admin@example.org', name: 'Admin', status: 'ACTIVE', role: 'ADMIN', locale: 'en',
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
}
const shell = {
  user, openCapture: vi.fn(), openSearch: vi.fn(), openBasket: vi.fn(), openAssetDetail: vi.fn(),
  onSelectTechnique: vi.fn(), onSearch: vi.fn(),
}

describe('Workspace route integration', () => {
  it('preserves valid combined filters without introducing missing or invalid keys', () => {
    const input = { q: '侧光', media: 'IMAGE', domain: 'lighting', technique: randomUUID(), pick: 'A-1,A-2' }
    expect(validateFilters(input)).toStrictEqual(input)
    expect(validateFilters({ view: 'favorites', q: '  glow  ' })).toStrictEqual({ view: 'favorites', q: 'glow' })
    expect(validateFilters({ media: 'bad', domain: 'bad', view: 'admin', q: ' ', technique: 42, pick: 'A-1,other' }))
      .toStrictEqual({})
    expect(validateFilters({ q: 'x'.repeat(257), pick: Array(21).fill('A-1').join(','), technique: 'bad' }))
      .toStrictEqual({})
    expect(validateFilters({ q: ['ignored'], pick: ['A-1'] })).toStrictEqual({})
  })

  it('retains bounded, validated collection, sorting and multi-select search values', () => {
    const id = randomUUID(), other = randomUUID()
    const filters = { collectionId: id, exclude: [id, other], sort: 'newest',
      domain: ['motion', 'color'], useTags: ['feedback', 'custom'], styleTags: ['beat-sync'], licenseType: 'COMMERCIAL' }
    expect(validateFilters(filters)).toEqual(filters)
    expect(validateFilters({ ...filters, exclude: [id, 'bad', other, id].join(','), useTags: 'feedback, custom' })).toEqual(filters)
    expect(validateFilters({ collectionId: 'bad', sort: 'bad', exclude: 'bad', styleTags: [' ', null] })).toEqual({})
  })

  it.each([
    ['discover', 'gl-discover'], ['library', 'gl-library'], ['inbox', 'inbox-page'],
    ['collections', 'ref-collections'], ['me', 'My Contributions &amp; Citations'], ['agents', 'PKCE S256'], ['admin', 'admin-form'],
  ] as const)('renders the real %s page with its workspace context', (page, marker) => {
    vi.stubGlobal('localStorage', { getItem: () => 'en' })
    const client = new QueryClient()
    const history = createMemoryHistory({ initialEntries: ['/' + page + '?media=IMAGE&q=sidelight'] })
    const router = createRouter({ routeTree: createRootRoute(), history })
    const html = renderToStaticMarkup(<RouterContextProvider router={router}>
      <LocaleProvider><QueryClientProvider client={client}>
        <AppShellContext.Provider value={shell}><WorkspacePage page={page} /></AppShellContext.Provider>
      </QueryClientProvider></LocaleProvider>
    </RouterContextProvider>)
    expect(html).toContain(marker)
    if (['inbox', 'collections', 'me', 'agents', 'admin'].includes(page)) {
      expect(html).toContain('class="page-shell ')
      expect(html).toContain('<header class="page-header">')
    }
    if (page === 'library') {
      expect(html).toContain('value="sidelight"')
      expect(html).not.toContain('data-domain="motion"')
    }
    client.clear()
    history.destroy()
  })
})
