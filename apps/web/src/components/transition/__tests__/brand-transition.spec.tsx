import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import {
  BrandTransitionProvider,
  resolveTransitionTimings,
  useBrandTransition,
} from '../BrandTransition.js'

describe('BrandTransition ("折页拾灵")', () => {
  it('matches prototype timings for full, compact, and reduced-motion modes', () => {
    expect(resolveTransitionTimings('full', false)).toEqual({
      swapAt: 240,
      exitAt: 690,
      doneAt: 1080,
    })
    expect(resolveTransitionTimings('compact', false)).toEqual({
      swapAt: 190,
      exitAt: 470,
      doneAt: 780,
    })
    expect(resolveTransitionTimings('full', true)).toEqual({
      swapAt: 180,
      exitAt: 240,
      doneAt: 450,
    })
    expect(resolveTransitionTimings('compact', true)).toEqual({
      swapAt: 180,
      exitAt: 240,
      doneAt: 450,
    })
  })

  it('renders an idle hidden overlay with 3-layer SVG mark and bilingual vector wordmarks', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'zh-CN' })
    const html = renderToStaticMarkup(
      <LocaleProvider>
        <BrandTransitionProvider>
          <div>app</div>
        </BrandTransitionProvider>
      </LocaleProvider>,
    )
    expect(html).toContain('class="shl-transition"')
    expect(html).toContain('data-phase="idle"')
    expect(html).toContain('data-locale="zh-CN"')
    expect(html).toContain('hidden=""')
    expect(html).toContain('class="shl-body"')
    expect(html).toContain('class="shl-flap"')
    expect(html).toContain('class="shl-sheen"')
    expect(html).toContain('class="shl-spark-ring"')
    expect(html).toContain('class="shl-spark"')
    expect(html).toContain('class="shl-en-svg"')
    expect(html).toContain('class="shl-zh-svg"')
  })

  it('degrades gracefully when useBrandTransition is invoked outside the provider', () => {
    const onSwap = vi.fn()
    const onDone = vi.fn()
    let playFn: ReturnType<typeof useBrandTransition>['play'] | null = null
    function Probe() {
      const ctrl = useBrandTransition()
      playFn = ctrl.play
      return <span>{String(ctrl.active)}</span>
    }
    const html = renderToStaticMarkup(<Probe />)
    expect(html).toContain('false')
    playFn!({ variant: 'compact', caption: 'test', onSwap, onDone })
    expect(onSwap).toHaveBeenCalledOnce()
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('preserves compositor-only curtain lift, zero scale(0), and reduced-motion crossfade rules', () => {
    const css = readFileSync(new URL('../brand-transition.css', import.meta.url), 'utf8')
    expect(css).toContain('@keyframes shlBodyIn')
    expect(css).toContain('@keyframes shlFlapUnfold')
    expect(css).toContain('@keyframes shlSheenSweep')
    expect(css).toContain('@keyframes shlSparkLand')
    expect(css).toContain('@keyframes shlSparkHalo')
    expect(css).toContain('@keyframes shlWordmarkReveal')
    expect(css).toContain('@keyframes shlVeilLift')
    expect(css).toContain('@keyframes shlPageSettle')
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
    const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(cssWithoutComments).not.toContain('scale(0)')
  })

  it('wires BrandTransition into App, AuthPage, Sidebar (/admin), and Topbar (signOut)', () => {
    const appSrc = readFileSync(new URL('../../../App.tsx', import.meta.url), 'utf8')
    const authSrc = readFileSync(new URL('../../../routes/auth/AuthPage.tsx', import.meta.url), 'utf8')
    const sidebarSrc = readFileSync(new URL('../../../layouts/Sidebar.tsx', import.meta.url), 'utf8')
    const topbarSrc = readFileSync(new URL('../../../layouts/Topbar.tsx', import.meta.url), 'utf8')

    expect(appSrc).toContain('<BrandTransitionProvider>')
    expect(authSrc).toContain("variant: 'full'")
    expect(authSrc).toContain('transition_sign_in')
    expect(authSrc).toContain('transition_invite')
    expect(sidebarSrc).toContain("variant: 'compact'")
    expect(sidebarSrc).toContain('transition_admin')
    expect(sidebarSrc).toContain('transition_curation')
    expect(topbarSrc).toContain("variant: 'compact'")
    expect(topbarSrc).toContain('transition_sign_out')
  })
})
