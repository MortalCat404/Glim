import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  computeRevealRadius,
  resolveThemeOrigin,
  runThemeTransition,
  type ThemeTransitionState,
} from '../theme.js'

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON() { return this },
  }
}

function fakeButton(bounds: DOMRect, connected = true) {
  const attrs = new Map<string, string>()
  return {
    isConnected: connected,
    offsetWidth: bounds.width,
    getBoundingClientRect: () => bounds,
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => { attrs.set(name, value) },
    removeAttribute: (name: string) => { attrs.delete(name) },
  } as unknown as HTMLElement & { getAttribute(name: string): string | null }
}

function fakeRoot(viewport = { width: 1280, height: 800 }) {
  const classes = new Set<string>()
  const animations: Array<{
    keyframes: PropertyIndexedKeyframes
    options: KeyframeAnimationOptions
    cancel: ReturnType<typeof vi.fn>
  }> = []
  const root = {
    clientWidth: viewport.width,
    clientHeight: viewport.height,
    classList: {
      add: (...names: string[]) => names.forEach(name => classes.add(name)),
      remove: (...names: string[]) => names.forEach(name => classes.delete(name)),
      contains: (name: string) => classes.has(name),
    },
    animate: vi.fn((keyframes: PropertyIndexedKeyframes, options: KeyframeAnimationOptions) => {
      const cancel = vi.fn()
      animations.push({ keyframes, options, cancel })
      return { cancel } as unknown as Animation
    }),
  }
  return { root: root as unknown as HTMLElement, classes, animations }
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function flushMicrotasks() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

afterEach(() => {
  vi.useRealTimers()
})

describe('theme circular reveal', () => {
  it('resolves exact center for icon buttons, clamped pointer for wide controls, and safe fallbacks', () => {
    const iconBtn = fakeButton(rect(1200, 15, 34, 34))
    const hiddenBtn = fakeButton(rect(0, 0, 0, 0))
    const menuItem = fakeButton(rect(16, 620, 210, 36))
    const detachedItem = fakeButton(rect(16, 620, 210, 36), false)
    const win = { innerWidth: 1280, innerHeight: 800 } as Window
    const doc = {
      documentElement: { clientWidth: 1280, clientHeight: 800 },
      querySelectorAll: () => [hiddenBtn, iconBtn],
    } as unknown as Document

    // Narrow button (<= 52px) radiates from exact center even if clicked near its corner
    expect(resolveThemeOrigin({ currentTarget: iconBtn, clientX: 1202, clientY: 17 }, doc, win))
      .toEqual({ x: 1217, y: 32 })

    // Wide menu item clamps pointer click inside bounds
    expect(resolveThemeOrigin({ currentTarget: menuItem, clientX: 142, clientY: 635 }, doc, win))
      .toEqual({ x: 142, y: 635 })
    expect(resolveThemeOrigin({ currentTarget: menuItem, clientX: 999, clientY: 500 }, doc, win))
      .toEqual({ x: 226, y: 620 })

    // Wide menu item activated via keyboard (0,0) uses center
    expect(resolveThemeOrigin({ currentTarget: menuItem, clientX: 0, clientY: 0 }, doc, win))
      .toEqual({ x: 121, y: 638 })

    // Disconnected element with pointer coords preserves click coordinates
    expect(resolveThemeOrigin({ currentTarget: detachedItem, clientX: 90, clientY: 640 }, doc, win))
      .toEqual({ x: 90, y: 640 })

    // Programmatic toggle falls back to first visible theme button
    expect(resolveThemeOrigin(undefined, doc, win)).toEqual({ x: 1217, y: 32 })

    // Compact viewport with no visible button falls back to top-right
    const emptyDoc = {
      documentElement: { clientWidth: 390, clientHeight: 844 },
      querySelectorAll: () => [],
    } as unknown as Document
    expect(resolveThemeOrigin(undefined, emptyDoc, { innerWidth: 390, innerHeight: 844 } as Window))
      .toEqual({ x: 362, y: 32 })

    // Explicit coordinates
    expect(resolveThemeOrigin({ x: 100, y: 200 }, doc, win)).toEqual({ x: 100, y: 200 })
  })

  it('computes the Euclidean distance to the farthest viewport corner', () => {
    const doc = { documentElement: { clientWidth: 1000, clientHeight: 800 } } as unknown as Document
    const win = { innerWidth: 1000, innerHeight: 800 } as Window
    expect(computeRevealRadius({ x: 100, y: 100 }, doc, win)).toBeCloseTo(Math.hypot(900, 700), 6)
    expect(computeRevealRadius({ x: 950, y: 32 }, doc, win)).toBeCloseTo(Math.hypot(950, 768), 6)
  })

  it('runs a circular clip-path reveal on ::view-transition-new(root) and pops the icon', async () => {
    const iconBtn = fakeButton(rect(1200, 15, 34, 34))
    const { root, classes, animations } = fakeRoot({ width: 1280, height: 800 })
    const ready = deferred()
    const finished = deferred()
    const apply = vi.fn()
    const state: ThemeTransitionState = { transition: null, animation: null }

    const doc = {
      documentElement: root,
      querySelectorAll: () => [iconBtn],
      startViewTransition: vi.fn((cb: () => void) => {
        expect(classes.has('theme-switching')).toBe(true)
        expect(classes.has('theme-transition')).toBe(true)
        expect(classes.has('theme-rm-fade')).toBe(false)
        cb()
        return {
          ready: ready.promise,
          finished: finished.promise,
          skipTransition: vi.fn(),
        } as unknown as ViewTransition
      }),
    } as unknown as Document & { startViewTransition: (cb: () => void) => ViewTransition }
    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      matchMedia: () => ({ matches: false }),
    } as unknown as Window

    runThemeTransition({ trigger: { currentTarget: iconBtn, clientX: 1210, clientY: 20 }, apply, state, doc, win })
    expect(apply).toHaveBeenCalledWith(true)
    expect(classes.has('theme-switching')).toBe(true)
    expect(classes.has('theme-transition')).toBe(true)

    ready.resolve()
    await flushMicrotasks()

    expect(classes.has('theme-switching')).toBe(false)
    expect(classes.has('theme-transition')).toBe(true)
    expect(iconBtn.getAttribute('data-theme-pop')).toBe('true')
    expect(animations).toHaveLength(1)
    const endR = Math.hypot(1217, 768)
    expect(animations[0]!.keyframes).toEqual({
      clipPath: [
        'circle(0px at 1217.0px 32.0px)',
        `circle(${endR.toFixed(1)}px at 1217.0px 32.0px)`,
      ],
    })
    expect(animations[0]!.options).toEqual({
      duration: 500,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      pseudoElement: '::view-transition-new(root)',
    })

    finished.resolve()
    await flushMicrotasks()

    expect(classes.size).toBe(0)
    expect(state.transition).toBeNull()
    expect(state.animation).toBeNull()
  })

  it('uses a reduced-motion crossfade without circular reveal or icon spin', async () => {
    const iconBtn = fakeButton(rect(1200, 15, 34, 34))
    const { root, classes, animations } = fakeRoot()
    const ready = deferred()
    const finished = deferred()
    const apply = vi.fn()
    const state: ThemeTransitionState = { transition: null, animation: null }

    const doc = {
      documentElement: root,
      querySelectorAll: () => [iconBtn],
      startViewTransition: vi.fn((cb: () => void) => {
        cb()
        return {
          ready: ready.promise,
          finished: finished.promise,
          skipTransition: vi.fn(),
        } as unknown as ViewTransition
      }),
    } as unknown as Document & { startViewTransition: (cb: () => void) => ViewTransition }
    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      matchMedia: () => ({ matches: true }),
    } as unknown as Window

    runThemeTransition({ trigger: iconBtn, apply, state, doc, win })
    expect(classes.has('theme-rm-fade')).toBe(true)
    expect(classes.has('theme-transition')).toBe(true)

    ready.resolve()
    await flushMicrotasks()

    expect(classes.has('theme-switching')).toBe(false)
    expect(classes.has('theme-rm-fade')).toBe(true)
    expect(animations).toHaveLength(0)
    expect(iconBtn.getAttribute('data-theme-pop')).toBeNull()

    finished.resolve()
    await flushMicrotasks()

    expect(classes.size).toBe(0)
  })

  it('handles rapid double-click interruption without letting stale transitions clear active classes', async () => {
    const iconBtn = fakeButton(rect(1200, 15, 34, 34))
    const { root, classes, animations } = fakeRoot()
    const first = { ready: deferred(), finished: deferred(), skipTransition: vi.fn() }
    const second = { ready: deferred(), finished: deferred(), skipTransition: vi.fn() }
    const transitions = [first, second]
    const state: ThemeTransitionState = { transition: null, animation: null }

    const doc = {
      documentElement: root,
      querySelectorAll: () => [iconBtn],
      startViewTransition: vi.fn((cb: () => void) => {
        cb()
        const next = transitions.shift()!
        return {
          ready: next.ready.promise,
          finished: next.finished.promise,
          skipTransition: next.skipTransition,
        } as unknown as ViewTransition
      }),
    } as unknown as Document & { startViewTransition: (cb: () => void) => ViewTransition }
    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      matchMedia: () => ({ matches: false }),
    } as unknown as Window

    runThemeTransition({ trigger: iconBtn, apply: vi.fn(), state, doc, win })
    first.ready.resolve()
    await flushMicrotasks()
    expect(animations).toHaveLength(1)

    // Second click interrupts the first transition mid-flight
    runThemeTransition({ trigger: iconBtn, apply: vi.fn(), state, doc, win })
    expect(first.skipTransition).toHaveBeenCalledOnce()
    expect(animations[0]!.cancel).toHaveBeenCalledOnce()

    // First transition settles late — must NOT strip classes for the second transition
    first.finished.resolve()
    await flushMicrotasks()
    expect(classes.has('theme-transition')).toBe(true)
    expect(classes.has('theme-switching')).toBe(true)

    second.ready.resolve()
    await flushMicrotasks()
    expect(classes.has('theme-switching')).toBe(false)
    expect(classes.has('theme-transition')).toBe(true)
    expect(animations).toHaveLength(2)

    second.finished.resolve()
    await flushMicrotasks()
    expect(classes.size).toBe(0)
  })

  it('degrades cleanly when startViewTransition is unavailable or throws', () => {
    const iconBtn = fakeButton(rect(1200, 15, 34, 34))
    const { root, classes } = fakeRoot()
    const state: ThemeTransitionState = { transition: null, animation: null }
    const apply = vi.fn()
    const win = { innerWidth: 1280, innerHeight: 800, matchMedia: () => ({ matches: false }) } as unknown as Window

    const noVtDoc = { documentElement: root, querySelectorAll: () => [iconBtn] } as unknown as Document
    runThemeTransition({ trigger: iconBtn, apply, state, doc: noVtDoc, win })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(iconBtn.getAttribute('data-theme-pop')).toBe('true')
    expect(classes.size).toBe(0)

    const throwingDoc = {
      documentElement: root,
      querySelectorAll: () => [iconBtn],
      startViewTransition: () => { throw new Error('unsupported') },
    } as unknown as Document & { startViewTransition: (cb: () => void) => ViewTransition }
    runThemeTransition({ trigger: iconBtn, apply, state, doc: throwingDoc, win })
    expect(apply).toHaveBeenCalledTimes(2)
    expect(classes.size).toBe(0)
  })

  it('keeps the prototype view-transition stacking, reduced-motion fade, and icon spin CSS rules', () => {
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    expect(css).toContain('html.theme-transition::view-transition-old(root) { z-index: 1; }')
    expect(css).toContain('html.theme-transition::view-transition-new(root) { z-index: 2; }')
    expect(css).toContain('html.theme-transition.theme-rm-fade::view-transition-old(root)')
    expect(css).toContain('html.theme-transition.theme-rm-fade::view-transition-new(root)')
    expect(css).toContain('glimThemeIconSpin')
    expect(css).toContain('[data-theme-toggle="button"][data-theme-pop="true"] svg')
    expect(css).toContain('.btn[data-theme-toggle="button"]:active:not(:disabled)')
  })

  it('awaits decoding of an active incomplete auth artwork image during view transition', async () => {
    const iconBtn = fakeButton(rect(1200, 15, 34, 34))
    const { root } = fakeRoot()
    const ready = deferred()
    const finished = deferred()
    const decodeDeferred = deferred<void>()
    const decode = vi.fn(() => decodeDeferred.promise)
    const activeArt = { complete: false, decode } as unknown as HTMLImageElement
    const state: ThemeTransitionState = { transition: null, animation: null }
    let callbackReturn: unknown

    const doc = {
      documentElement: root,
      querySelectorAll: () => [iconBtn],
      querySelector: (selector: string) => (selector === '[data-auth-art-active="true"]' ? activeArt : null),
      startViewTransition: vi.fn((cb: () => void) => {
        callbackReturn = cb()
        return {
          ready: ready.promise,
          finished: finished.promise,
          skipTransition: vi.fn(),
        } as unknown as ViewTransition
      }),
    } as unknown as Document & { startViewTransition: (cb: () => void) => ViewTransition }
    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      matchMedia: () => ({ matches: false }),
    } as unknown as Window

    runThemeTransition({ trigger: iconBtn, apply: vi.fn(), state, doc, win })
    expect(decode).toHaveBeenCalledOnce()
    expect(callbackReturn).toBeInstanceOf(Promise)
    decodeDeferred.resolve()
    await (callbackReturn as Promise<void>)
    finished.resolve()
    await flushMicrotasks()
  })
})
