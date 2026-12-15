import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { readPreference, savePreference } from '../lib/preferences.js'

export type Theme = 'dark' | 'light'

interface ThemeContextValue {
  theme: Theme
  setTheme: (value: Theme) => void
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => readPreference('glim.theme') === 'light' ? 'light' : 'dark')
  const transitionRef = useRef<ViewTransition | null>(null)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    savePreference('glim.theme', theme)
  }, [theme])

  const toggleTheme = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    const doc = document as Document & { startViewTransition?: (cb: () => void) => ViewTransition }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    const apply = () => {
      document.documentElement.dataset.theme = next
      savePreference('glim.theme', next)
      setTheme(next)
    }

    transitionRef.current?.skipTransition()
    if (reduced || typeof doc.startViewTransition !== 'function') {
      apply()
      return
    }

    const root = document.documentElement
    root.classList.add('theme-switching')
    try {
      const transition = doc.startViewTransition(apply)
      transitionRef.current = transition
      void transition.finished.finally(() => {
        if (transitionRef.current === transition) {
          transitionRef.current = null
          root.classList.remove('theme-switching')
        }
      })
    } catch {
      root.classList.remove('theme-switching')
      apply()
    }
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
