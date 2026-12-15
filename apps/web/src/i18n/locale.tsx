import type { Locale } from '@glim/contracts'
import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { readPreference, savePreference } from '../lib/preferences.js'
import { m } from './paraglide/messages.js'

export type MessageKey = keyof typeof m
interface LocaleContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (id: MessageKey) => string
}

const LocaleContext = createContext<LocaleContextValue | null>(null)

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(() => readPreference('glim.locale') === 'en' ? 'en' : 'zh-CN')
  useLayoutEffect(() => {
    document.documentElement.lang = locale
    document.title = locale === 'zh-CN' ? '拾灵 · Glim' : 'Glim · Visual Memory'
    savePreference('glim.locale', locale)
  }, [locale])
  // Pass the locale per call so changing language never reloads a one-time link.
  const value = useMemo<LocaleContextValue>(() => ({
    locale, setLocale, t: id => m[id]({}, { locale }),
  }), [locale])
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useLocale() {
  const value = useContext(LocaleContext)
  if (!value) throw new Error('useLocale requires LocaleProvider')
  return value
}

export function useOptionalLocale(): Locale {
  return useContext(LocaleContext)?.locale ?? 'en'
}
