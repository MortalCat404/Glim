import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { readPreference, savePreference } from '../lib/preferences.js'

export type Theme = 'dark' | 'light'

export interface ThemeOrigin {
  x: number
  y: number
}

export type ThemeToggleTrigger =
  | ThemeOrigin
  | {
    currentTarget?: EventTarget | null
    target?: EventTarget | null
    clientX?: number
    clientY?: number
  }
  | HTMLElement
  | null
  | undefined

export interface ThemeTransitionState {
  transition: ViewTransition | null
  animation: Animation | null
}

const THEME_CLASSES = ['theme-switching', 'theme-transition', 'theme-rm-fade'] as const
const THEME_REVEAL_DURATION_MS = 500
const THEME_REVEAL_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'
const iconPopTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>()

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function isElementNode(value: unknown): value is HTMLElement {
  return typeof value === 'object' && value !== null
    && typeof (value as HTMLElement).getBoundingClientRect === 'function'
    && 'isConnected' in value
}

function isThemeOrigin(value: unknown): value is ThemeOrigin {
  return typeof value === 'object' && value !== null
    && typeof (value as ThemeOrigin).x === 'number'
    && typeof (value as ThemeOrigin).y === 'number'
    && Number.isFinite((value as ThemeOrigin).x)
    && Number.isFinite((value as ThemeOrigin).y)
}

function getViewportSize(
  doc: Pick<Document, 'documentElement'>,
  win: Pick<Window, 'innerWidth' | 'innerHeight'>,
) {
  const width = Math.max(win.innerWidth || 0, doc.documentElement?.clientWidth || 0)
  const height = Math.max(win.innerHeight || 0, doc.documentElement?.clientHeight || 0)
  return { width, height }
}

function originFromRect(rect: DOMRect, hasPointer: boolean, clientX: number, clientY: number): ThemeOrigin | null {
  if (rect.width <= 0 || rect.height <= 0) return null
  // Narrow icon button: always radiate from its exact center (matches prototype).
  if (rect.width <= 52) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  // Wide control (e.g. menu item or pill): clamp pointer coordinates inside the control bounds.
  if (hasPointer) return { x: clamp(clientX, rect.left, rect.right), y: clamp(clientY, rect.top, rect.bottom) }
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

export function resolveThemeOrigin(
  trigger?: ThemeToggleTrigger,
  doc: Pick<Document, 'querySelectorAll' | 'documentElement'> = document,
  win: Pick<Window, 'innerWidth' | 'innerHeight'> = window,
): ThemeOrigin {
  const { width, height } = getViewportSize(doc, win)
  if (isThemeOrigin(trigger)) {
    return {
      x: width > 0 ? clamp(trigger.x, 0, width) : trigger.x,
      y: height > 0 ? clamp(trigger.y, 0, height) : trigger.y,
    }
  }

  let target: HTMLElement | null = null
  let clientX = 0
  let clientY = 0
  if (isElementNode(trigger)) {
    target = trigger
  } else if (trigger && typeof trigger === 'object') {
    if (isElementNode(trigger.currentTarget)) target = trigger.currentTarget
    else if (isElementNode(trigger.target)) target = trigger.target
    if (typeof trigger.clientX === 'number' && Number.isFinite(trigger.clientX)) clientX = trigger.clientX
    if (typeof trigger.clientY === 'number' && Number.isFinite(trigger.clientY)) clientY = trigger.clientY
  }

  const hasPointer = clientX !== 0 || clientY !== 0
  if (target?.isConnected) {
    const resolved = originFromRect(target.getBoundingClientRect(), hasPointer, clientX, clientY)
    if (resolved) return resolved
  }

  if (hasPointer) {
    return {
      x: width > 0 ? clamp(clientX, 0, width) : clientX,
      y: height > 0 ? clamp(clientY, 0, height) : clientY,
    }
  }

  for (const button of doc.querySelectorAll<HTMLElement>('[data-theme-toggle="button"]')) {
    if (!button.isConnected) continue
    const resolved = originFromRect(button.getBoundingClientRect(), false, 0, 0)
    if (resolved) return resolved
  }

  return { x: Math.max(24, width - 28), y: 32 }
}

export function computeRevealRadius(
  origin: ThemeOrigin,
  doc: Pick<Document, 'documentElement'> = document,
  win: Pick<Window, 'innerWidth' | 'innerHeight'> = window,
): number {
  const { width, height } = getViewportSize(doc, win)
  return Math.hypot(
    Math.max(Math.abs(origin.x), Math.abs(width - origin.x)),
    Math.max(Math.abs(origin.y), Math.abs(height - origin.y)),
  )
}

export function popThemeIcons(doc: Pick<Document, 'querySelectorAll'> = document) {
  for (const button of doc.querySelectorAll<HTMLElement>('[data-theme-toggle="button"]')) {
    const existing = iconPopTimers.get(button)
    if (existing !== undefined) clearTimeout(existing)
    button.removeAttribute('data-theme-pop')
    void button.offsetWidth
    button.setAttribute('data-theme-pop', 'true')
    const timer = setTimeout(() => {
      button.removeAttribute('data-theme-pop')
      iconPopTimers.delete(button)
    }, 400)
    iconPopTimers.set(button, timer)
  }
}

export function runThemeTransition(options: {
  trigger?: ThemeToggleTrigger
  apply: (sync: boolean) => void
  state: ThemeTransitionState
  doc?: Document & { startViewTransition?: (cb: () => void) => ViewTransition }
  win?: Window
}) {
  const doc = options.doc ?? (document as Document & { startViewTransition?: (cb: () => void) => ViewTransition })
  const win = options.win ?? window
  const root = doc.documentElement
  const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const origin = resolveThemeOrigin(options.trigger, doc, win)

  if (options.state.transition) {
    const previous = options.state.transition
    options.state.transition = null
    try { previous.skipTransition() } catch { /* ignore already-settled transition */ }
  }
  if (options.state.animation) {
    try { options.state.animation.cancel() } catch { /* ignore already-settled animation */ }
    options.state.animation = null
  }

  if (typeof doc.startViewTransition !== 'function') {
    options.apply(true)
    if (!reduced) popThemeIcons(doc)
    return
  }

  const endRadius = computeRevealRadius(origin, doc, win)
  root.classList.add('theme-switching', 'theme-transition')
  if (reduced) root.classList.add('theme-rm-fade')
  else root.classList.remove('theme-rm-fade')

  let vt: ViewTransition
  try {
    vt = doc.startViewTransition(() => {
      options.apply(true)
      const activeArt = typeof doc.querySelector === 'function'
        ? doc.querySelector<HTMLImageElement>('[data-auth-art-active="true"]')
        : null
      if (activeArt && !activeArt.complete && typeof activeArt.decode === 'function') {
        return Promise.race([
          activeArt.decode().catch(() => undefined),
          new Promise<void>(resolve => setTimeout(resolve, 120)),
        ]) as unknown as void
      }
    })
  } catch {
    root.classList.remove(...THEME_CLASSES)
    options.apply(true)
    if (!reduced) popThemeIcons(doc)
    return
  }

  options.state.transition = vt
  void vt.ready.then(() => {
    if (options.state.transition !== vt) return
    root.classList.remove('theme-switching')
    if (reduced) return
    popThemeIcons(doc)
    if (typeof root.animate === 'function') {
      try {
        options.state.animation = root.animate(
          {
            clipPath: [
              `circle(0px at ${origin.x.toFixed(1)}px ${origin.y.toFixed(1)}px)`,
              `circle(${endRadius.toFixed(1)}px at ${origin.x.toFixed(1)}px ${origin.y.toFixed(1)}px)`,
            ],
          },
          {
            duration: THEME_REVEAL_DURATION_MS,
            easing: THEME_REVEAL_EASING,
            pseudoElement: '::view-transition-new(root)',
          },
        )
      } catch {
        // Pseudo-element WAAPI unsupported; the view transition still completes cleanly.
      }
    }
  }).catch(() => {
    if (options.state.transition === vt) {
      root.classList.remove(...THEME_CLASSES)
    }
  })

  void vt.finished.finally(() => {
    if (options.state.transition === vt) {
      options.state.transition = null
      options.state.animation = null
      root.classList.remove(...THEME_CLASSES)
    }
  })
}

interface ThemeContextValue {
  theme: Theme
  setTheme: (value: Theme) => void
  toggleTheme: (trigger?: ThemeToggleTrigger) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => readPreference('glim.theme') === 'light' ? 'light' : 'dark')
  const themeRef = useRef<Theme>(theme)
  const transitionStateRef = useRef<ThemeTransitionState>({ transition: null, animation: null })

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    savePreference('glim.theme', theme)
  }, [theme])

  useEffect(() => () => {
    const active = transitionStateRef.current
    if (active.transition) {
      const vt = active.transition
      active.transition = null
      try { vt.skipTransition() } catch { /* ignore */ }
    }
    if (active.animation) {
      try { active.animation.cancel() } catch { /* ignore */ }
      active.animation = null
    }
    document.documentElement.classList.remove(...THEME_CLASSES)
  }, [])

  const setTheme = useCallback((value: Theme) => {
    themeRef.current = value
    setThemeState(value)
  }, [])

  const toggleTheme = useCallback((trigger?: ThemeToggleTrigger) => {
    const next: Theme = themeRef.current === 'dark' ? 'light' : 'dark'
    themeRef.current = next
    runThemeTransition({
      trigger,
      state: transitionStateRef.current,
      apply: sync => {
        const target = themeRef.current
        document.documentElement.dataset.theme = target
        savePreference('glim.theme', target)
        if (sync) {
          flushSync(() => setThemeState(target))
        } else {
          setThemeState(target)
        }
      },
    })
  }, [])

  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme requires ThemeProvider')
  return value
}

export function useOptionalTheme(): Theme {
  return useContext(ThemeContext)?.theme ?? 'dark'
}
