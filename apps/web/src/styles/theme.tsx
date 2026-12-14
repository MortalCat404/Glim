import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { readPreference, savePreference } from '../lib/preferences.js'

export type Theme = 'dark' | 'light'
const ThemeContext = createContext<{ theme: Theme; setTheme: (value: Theme) => void } | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => readPreference('glim.theme') === 'light' ? 'light' : 'dark')
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    savePreference('glim.theme', theme)
  }, [theme])
  const value = useMemo(() => ({ theme, setTheme }), [theme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme requires ThemeProvider')
  return value
}
