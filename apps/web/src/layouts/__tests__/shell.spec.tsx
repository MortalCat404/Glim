import { DomainSlugSchema, LicenseTypeSchema, MediaTypeSchema, UserRoleSchema } from '@glim/contracts'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { BrandMark } from '../../components/ui/BrandMark.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { LocaleProvider } from '../../i18n/locale.js'
import { ThemeProvider } from '../../styles/theme.js'
import { navigation, validateFilters } from '../navigation.js'
import { LocaleSwitch, Preferences, ThemeToggleButton } from '../Preferences.js'

describe('studio shell', () => {
  it.each(UserRoleSchema.options)('exposes the controlled navigation for %s', role => {
    const links = navigation(role).flatMap(section => section.links)
    expect(links.some(link => link.to === '/admin')).toBe(role === 'ADMIN' || role === 'CURATOR')
    expect(links.flatMap(link => link.search?.domain ?? [])).toEqual(DomainSlugSchema.options)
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
})
