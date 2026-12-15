import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { readPreference, savePreference } from '../lib/preferences.js'

export type Theme = 'dark' | 'light'

interface ThemeContextValue {
  theme: Theme
  setTheme: (value: Theme) => void
  toggleTheme: (origin?: HTMLElement | null) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => readPreference('glim.theme') === 'light' ? 'light' : 'dark')
  const transitionRef = useRef<ViewTransition | null>(null)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    savePreference('glim.theme', theme)
  }, [theme])

  const toggleTheme = useCallback((origin?: HTMLElement | null) => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    const doc = document as Document & { startViewTransition?: (cb: () => void) => ViewTransition }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    const apply = () => {
      document.documentElement.dataset.theme = next
      savePreference('glim.theme', next)
      setTheme(next)
    }

    if (typeof doc.startViewTransition !== 'function') {
      apply()
      return
    }

    let x = Math.max(24, window.innerWidth - 28)
    let y = 32
    if (origin?.isConnected) {
      const rect = origin.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        x = rect.left + rect.width / 2
        y = rect.top + rect.height / 2
      }
    }

    try { transitionRef.current?.skipTransition() } catch { /* ignore */ }
    const root = document.documentElement
    const endR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
    root.classList.add('theme-switching')
    root.classList.toggle('theme-rm-fade', reduced)

    let vt: ViewTransition
    try {
      vt = doc.startViewTransition(apply)
    } catch {
      root.classList.remove('theme-switching', 'theme-rm-fade')
      apply()
      return
    }
    transitionRef.current = vt
    void vt.ready.then(() => {
      if (transitionRef.current !== vt) return
      root.classList.remove('theme-switching')
      if (reduced) return
      root.animate(
        { clipPath: [`circle(0px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`, `circle(${endR.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`] },
        { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
      )
    }).catch(() => {
      if (transitionRef.current === vt) root.classList.remove('theme-switching', 'theme-rm-fade')
    })
    void vt.finished.finally(() => {
      if (transitionRef.current === vt) {
        transitionRef.current = null
        root.classList.remove('theme-switching', 'theme-rm-fade')
      }
    })
  }, [theme])

  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, toggleTheme])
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
