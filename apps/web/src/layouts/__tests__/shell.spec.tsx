import { DomainSlugSchema, LicenseTypeSchema, MediaTypeSchema, UserRoleSchema, type UserDto } from '@glim/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { BrandTransitionProvider } from '../../components/transition/BrandTransition.js'
import { BrandMark } from '../../components/ui/BrandMark.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { LocaleProvider } from '../../i18n/locale.js'
import { ThemeProvider } from '../../styles/theme.js'
import { DOMAIN_DISPLAY_ORDER, navigation, validateFilters } from '../navigation.js'
import { LocaleSwitch, Preferences, ThemeToggleButton } from '../Preferences.js'
import { Sidebar } from '../Sidebar.js'

describe('studio shell', () => {
  it.each(UserRoleSchema.options)('exposes the controlled navigation for %s', role => {
    const links = navigation(role).flatMap(section => section.links)
    expect(links.some(link => link.to === '/admin')).toBe(role === 'ADMIN' || role === 'CURATOR')
    expect(links.flatMap(link => link.search?.domain ?? [])).toEqual(DOMAIN_DISPLAY_ORDER)
    expect([...links.flatMap(link => link.search?.domain ?? [])].sort()).toEqual([...DomainSlugSchema.options].sort())
    expect(links.flatMap(link => link.search?.media ?? []).sort()).toEqual([...MediaTypeSchema.options].sort())
    for (const { search } of links) {
      if (search) expect(validateFilters({ ...search })).toEqual(search)
    }
    expect(validateFilters({ media: 'unsupported', domain: 'unknown', view: 'admin' })).toEqual({})
  })

  it.each([
    ['zh-CN', '拾灵', ['内部原创', '可商用素材', '外部参考 · 仅灵感', '保密']],
    ['en', 'Glim', ['Internal original', 'Commercial license', 'External · Inspiration only', 'Confidential']],
  ] as const)('renders all four licenses with localized labels in %s', (locale, name, labels) => {
    vi.stubGlobal('localStorage', { getItem: () => locale })
    const html = renderToStaticMarkup(
      <LocaleProvider>
        <BrandMark /><BrandMark appName="Studio" />
        {LicenseTypeSchema.options.map(license => <LicenseBadge key={license} license={license} />)}
      </LocaleProvider>,
    )
    expect(html).toContain(name)
    expect(html).toContain('Studio')
    expect(html).toContain('class="brand-en-svg"')
    expect(html).toContain('class="brand-zh-svg"')
    LicenseTypeSchema.options.forEach((license, index) => {
      expect(html).toContain(`data-license="${license}">${labels[index]}</span>`)
    })
  })

  it('renders the tactile segmented locale switch with sliding thumb and keeps topbar theme-only', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'glim.locale' ? 'zh-CN' : 'dark' })
    const switchHtml = renderToStaticMarkup(<LocaleProvider><LocaleSwitch /></LocaleProvider>)
    expect(switchHtml).toContain('role="radiogroup"')
    expect(switchHtml).toContain('class="locale-thumb"')
    expect(switchHtml).toContain('data-locale="zh-CN"')
    expect(switchHtml).toContain('aria-checked="true">中文</button>')
    expect(switchHtml).toContain('aria-checked="false">EN</button>')

    const topbarThemeHtml = renderToStaticMarkup(<ThemeProvider><LocaleProvider><ThemeToggleButton /></LocaleProvider></ThemeProvider>)
    expect(topbarThemeHtml).toContain('data-theme-toggle="button"')
    expect(topbarThemeHtml).not.toContain('locale-switch')

    const authToolsHtml = renderToStaticMarkup(<ThemeProvider><LocaleProvider><Preferences /></LocaleProvider></ThemeProvider>)
    expect(authToolsHtml).toContain('locale-switch')
    expect(authToolsHtml).toContain('data-theme-toggle="button"')

    const topbarSrc = readFileSync(new URL('../Topbar.tsx', import.meta.url), 'utf8')
    expect(topbarSrc).toContain('<ThemeToggleButton />')
    expect(topbarSrc).not.toContain('{!compact && <Preferences />}')
    expect(topbarSrc).toContain('<Preferences menu />')

    const sidebarSrc = readFileSync(new URL('../Sidebar.tsx', import.meta.url), 'utf8')
    expect(sidebarSrc).toContain('side="top" align="start"')
  })

  it('horizontally centers PageShell pages with a bounded default width', () => {
    const shellCss = readFileSync(new URL('../../styles/shell.css', import.meta.url), 'utf8')
    const pageShellRule = shellCss.match(/\.page-shell\s*\{[^}]*\}/)?.[0] ?? ''
    expect(pageShellRule).toContain('margin-inline: auto')
    expect(pageShellRule).toContain('max-width: var(--page-max-w, 1420px)')

    const accessCss = readFileSync(new URL('../../features/agents/access.css', import.meta.url), 'utf8')
    expect(accessCss).toContain('.access-page { --page-max-w: 1220px; }')

    const collectionsCss = readFileSync(new URL('../../features/collections/collections.css', import.meta.url), 'utf8')
    expect(collectionsCss).toContain('.ref-collections { --page-max-w: 1500px;')
  })

  it('hides domains without active techniques in the sidebar and restores them once populated', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'en' })
    vi.stubGlobal('window', { location: { origin: 'http://glim.localhost:8080' } })
    const user: UserDto = {
      id: 'u-1', email: 'member@example.org', name: 'Member', status: 'ACTIVE', role: 'MEMBER', locale: 'en',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }
    const baseTechnique = {
      aliasesZh: [], aliasesEn: [], rhythmTags: [], summaryZh: null, summaryEn: null,
      implementationGuideZh: null, implementationGuideEn: null, promptSnippetZh: null, promptSnippetEn: null,
      demoAssetId: null, mergedIntoId: null,
    }
    const renderSidebar = (uiStatus: 'DEPRECATED' | 'ACTIVE') => {
      const client = new QueryClient()
      client.setQueryData(['taxonomy'], {
        updatedAt: new Date().toISOString(),
        domains: [
          { id: 'd-motion', slug: 'motion' as const, nameZh: '动效', nameEn: 'Motion', sortOrder: 5 },
          { id: 'd-ui', slug: 'ui_component' as const, nameZh: 'UI 组件', nameEn: 'UI components', sortOrder: 8 },
        ],
        techniques: [
          { ...baseTechnique, id: 't-motion', domainId: 'd-motion', code: 'T-42', nameZh: '弹簧回弹', nameEn: 'Spring', status: 'ACTIVE' as const },
          { ...baseTechnique, id: 't-ui', domainId: 'd-ui', code: 'T-87', nameZh: '模态框', nameEn: 'Modal', status: uiStatus },
        ],
        relations: [],
      })
      const history = createMemoryHistory({ initialEntries: ['/library'] })
      const router = createRouter({ routeTree: createRootRoute(), history })
      const html = renderToStaticMarkup(
        <RouterContextProvider router={router}>
          <LocaleProvider>
            <BrandTransitionProvider>
              <QueryClientProvider client={client}>
                <Sidebar mode="full" user={user} onToggle={() => {}} onNavigate={() => {}} onOpenShortcuts={() => {}} />
              </QueryClientProvider>
            </BrandTransitionProvider>
          </LocaleProvider>
        </RouterContextProvider>,
      )
      client.clear()
      history.destroy()
      return html
    }
    const hiddenHtml = renderSidebar('DEPRECATED')
    expect(hiddenHtml).toContain('data-domain="motion"')
    expect(hiddenHtml).not.toContain('data-domain="ui_component"')

    const visibleHtml = renderSidebar('ACTIVE')
    expect(visibleHtml).toContain('data-domain="motion"')
    expect(visibleHtml).toContain('data-domain="ui_component"')
    // Verify Library sits directly above Filter Library, and Inbox sits inside My Collections right above Favorites.
    expect(visibleHtml.indexOf('href="/library"')).toBeLessThan(visibleHtml.indexOf('id="sb-grp-dims"'))
    expect(visibleHtml.indexOf('id="sb-grp-dims"')).toBeLessThan(visibleHtml.indexOf('id="sb-grp-colls"'))
    expect(visibleHtml.indexOf('id="sb-grp-colls"')).toBeLessThan(visibleHtml.indexOf('href="/inbox"'))
    expect(visibleHtml.indexOf('href="/inbox"')).toBeLessThan(visibleHtml.indexOf('data-glim-fav-link="true"'))
  })

  it('collapses desktop sidebar into the 60px narrow icon rail matching the prototype', () => {
    const appShellSrc = readFileSync(new URL('../AppShell.tsx', import.meta.url), 'utf8')
    expect(appShellSrc).toContain("const mode = screen === 'full' && collapsed ? 'rail' : screen")
    expect(appShellSrc).not.toContain("'collapsed'")

    vi.stubGlobal('localStorage', { getItem: () => 'zh-CN' })
    vi.stubGlobal('window', { location: { origin: 'http://glim.localhost:8080' } })
    const user: UserDto = {
      id: 'u-1', email: 'admin@example.org', name: '林夏', status: 'ACTIVE', role: 'ADMIN', locale: 'zh-CN',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }
    const client = new QueryClient()
    const history = createMemoryHistory({ initialEntries: ['/library'] })
    const router = createRouter({ routeTree: createRootRoute(), history })
    const railHtml = renderToStaticMarkup(
      <RouterContextProvider router={router}>
        <LocaleProvider>
          <BrandTransitionProvider>
            <QueryClientProvider client={client}>
              <Sidebar mode="rail" user={user} onToggle={() => {}} onNavigate={() => {}} onOpenShortcuts={() => {}} />
            </QueryClientProvider>
          </BrandTransitionProvider>
        </LocaleProvider>
      </RouterContextProvider>,
    )
    client.clear()
    history.destroy()

    expect(railHtml).toContain('data-mode="rail"')
    expect(railHtml).toContain('class="sidebar-nav rail-nav"')
    expect(railHtml).toContain('aria-label="筛选灵感"')
    expect(railHtml).toContain('aria-label="收件箱"')
    expect(railHtml).toContain('aria-label="工作区"')
  })
})
