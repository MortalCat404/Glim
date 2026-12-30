import { readFileSync } from 'node:fs'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appleProject, appleRubberband } from '../../../features/detail/reference-ui.js'
import { FavCollectionIcon, GlimBookmarkButton, stepSpring1 } from '../GlimBookmarkButton.js'
import { flashCopyButton, GlimCopyIcon } from '../GlimCopyIcon.js'
import { SpringSeg } from '../SpringSeg.js'

vi.mock('react', async load => {
  const react = await load<typeof import('react')>()
  return { ...react, useRef: vi.fn(react.useRef), useLayoutEffect: vi.fn(react.useLayoutEffect) }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('glim action primitives', () => {
  it('renders Proposal A Glim Spark Card SVG and morphs button label for 1350ms on copy', () => {
    const svg = renderToStaticMarkup(<GlimCopyIcon />)
    expect(svg).toContain('class="glim-cp-ico"')
    for (const part of ['cp-back', 'cp-front', 'cp-glyph', 'cp-check', 'cp-spark']) {
      expect(svg).toContain(part)
    }

    vi.useFakeTimers()
    const classes = new Set<string>(['glim-cp-btn'])
    const label = { textContent: '复制提示词' }
    const fakeBtn = {
      classList: {
        contains: (c: string) => classes.has(c),
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
      },
      dataset: { cpDone: '已复制提示词' } as Record<string, string | undefined>,
      querySelector: (sel: string) => (sel === '.cp-lbl' ? label : null),
    } as unknown as HTMLElement

    flashCopyButton(fakeBtn)
    expect(classes.has('is-copied')).toBe(true)
    expect(label.textContent).toBe('已复制提示词')

    vi.advanceTimersByTime(1349)
    expect(classes.has('is-copied')).toBe(true)
    vi.advanceTimersByTime(2)
    expect(classes.has('is-copied')).toBe(false)
    expect(label.textContent).toBe('复制提示词')
    expect(fakeBtn.dataset.cpOrig).toBeUndefined()
  })

  it('renders Fluid Bookmark states across overlay, icon, and detail variants plus sidebar icon', () => {
    const unsaved = renderToStaticMarkup(<GlimBookmarkButton saved={false} variant="overlay" aria-label="Save" />)
    expect(unsaved).toContain('gl-ov glim-bm-btn')
    expect(unsaved).toContain('aria-pressed="false"')
    expect(unsaved).not.toContain('is-saved')
    expect(unsaved).toContain('bm-plain')
    expect(unsaved).toContain('bm-bird-body')
    expect(unsaved).toContain('bm-bird-head')
    expect(unsaved).toContain('bm-spark-flash')
    expect(unsaved).toContain('glim-bm-ring')

    const savedDetail = renderToStaticMarkup(<GlimBookmarkButton saved variant="detail" label="已收藏 · 2" />)
    expect(savedDetail).toContain('data-detail="1"')
    expect(savedDetail).toContain('is-saved')
    expect(savedDetail).toContain('aria-pressed="true"')
    expect(savedDetail).toContain('class="bm-lbl">已收藏 · 2<')

    const icon = renderToStaticMarkup(<FavCollectionIcon hasSaved />)
    expect(icon).toContain('sb-fav-ico has-saved')
    expect(icon).toContain('pill-ring')
  })

  it('converges spring physics and computes rubberband/projection cleanly', () => {
    let x = 0
    let v = 0
    for (let i = 0; i < 120; i++) {
      ;[x, v] = stepSpring1(x, v, 1, 1.0, 0.28, 1 / 60)
    }
    expect(Math.abs(x - 1)).toBeLessThan(0.001)
    expect(Math.abs(v)).toBeLessThan(0.01)

    const rbSmall = appleRubberband(-40, 220, 0.42)
    const rbLarge = appleRubberband(-400, 220, 0.42)
    expect(rbSmall).toBeLessThan(0)
    expect(rbLarge).toBeLessThan(rbSmall)
    expect(Math.abs(rbLarge)).toBeLessThan(220)
    expect(appleProject(1000, 0.996)).toBeGreaterThan(200)
  })

  it('renders SpringSeg tablist and obeys zero backdrop-filter / scale(0) CSS iron laws', () => {
    const html = renderToStaticMarkup(
      <SpringSeg
        value="annotations"
        onChange={() => {}}
        ariaLabel="Shelf"
        options={[
          { value: 'related', label: 'Related' },
          { value: 'annotations', label: 'Tags', badge: <span className="dshelf-cnt">3</span> },
        ]}
      />,
    )
    expect(html).toContain('role="tablist"')
    expect(html).toContain('class="s-thumb"')
    expect(html).toContain('aria-selected="true"')
    expect(html).toContain('class="on"')

    const css = readFileSync(new URL('../glim-actions.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toMatch(/backdrop-filter/i)
    expect(css).not.toContain('scale(0)')
    expect(css).not.toMatch(/will-change:[^;]*\bwidth\b/)
  })

  it('moves SpringSeg with transforms alone, settles at idle and snaps for reduced motion', () => {
    let reduced = false
    let active = { left: 3, width: 64 }
    const seg = {
      clientLeft: 0,
      getBoundingClientRect: () => ({ left: 0 }),
      querySelector: () => ({ getBoundingClientRect: () => active }),
    }
    const fill = { style: { transform: '' } }
    const end = { style: { transform: '' } }
    const thumb = { style: { transform: '' }, querySelector: (s: string) => s === '.s-fill' ? fill : end }
    vi.mocked(React.useRef).mockReturnValueOnce({ current: seg }).mockReturnValueOnce({ current: thumb })
    const effects = vi.mocked(React.useLayoutEffect).mockClear().mockImplementationOnce(() => {})
    vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced }), addEventListener() {}, removeEventListener() {} })
    vi.stubGlobal('ResizeObserver', class {
      constructor(private notify: () => void) {}
      observe() { this.notify() }
      disconnect() {}
    })
    let frame: FrameRequestCallback | undefined
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frame = cb; return 1 })
    vi.stubGlobal('cancelAnimationFrame', () => { frame = undefined })
    renderToStaticMarkup(<SpringSeg value="one" options={[{ value: 'one', label: 'One' }]} onChange={() => {}} />)
    const measure = effects.mock.calls[0]![0]
    const release = measure()
    const start = thumb.style.transform
    release?.()
    active = { left: 67, width: 120 }
    const stop = measure()
    expect(frame).toBeTypeOf('function')
    const now = performance.now()
    for (let i = 1; i <= 120 && frame; i++) {
      const step: FrameRequestCallback = frame
      frame = undefined
      step(now + i * 16)
      if (i === 1) {
        expect(thumb.style.transform).not.toBe(start)
        expect(thumb.style.transform).not.toContain('67.00px')
      }
      for (const layer of [thumb, fill, end]) expect(Object.keys(layer.style)).toEqual(['transform'])
    }
    expect(frame).toBeUndefined()
    expect(thumb.style.transform).toContain('67.00px')
    expect(fill.style.transform).toBe('scaleX(104.00)')
    stop?.()
    reduced = true
    active = { left: 3, width: 64 }
    measure()?.()
    expect(thumb.style.transform).toBe(start)
    expect(frame).toBeUndefined()
  })
})
