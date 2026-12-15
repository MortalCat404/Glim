import { useQuery } from '@tanstack/react-query'
import { Command } from 'cmdk'
import {
  Clock, Eye, Globe, Image, MousePointer2, Plus, Search, ShoppingBasket, Tags, Video,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dialog } from '../../components/ui/Dialog.js'
import { useLocale } from '../../i18n/locale.js'
import { mediaLabels } from '../../layouts/navigation.js'
import { pureGalleryStore, readPreference, savePreference } from '../../lib/preferences.js'
import { discoveryApi, useDebouncedTerm, type SearchPage } from './api.js'
import { names, useCopy } from './copy.js'
import { filterTechniques, useTaxonomySnapshot } from './useTaxonomySnapshot.js'
import './search.css'

export interface CommandSearchProps {
  onSelectAsset: (id: string) => void
  onSelectTechnique: (id: string) => void
  onSearch: (term: string) => void
  onCapture?: () => void
  onOpenBasket?: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

const RECENT_KEY = 'glim.recent-searches'
function readRecent(): string[] {
  try {
    const raw = JSON.parse(readPreference(RECENT_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string' && !!v.trim()).slice(0, 4) : []
  } catch { return [] }
}
function saveRecent(term: string) {
  const clean = term.trim()
  if (!clean) return
  const next = [clean, ...readRecent().filter(item => item !== clean)].slice(0, 4)
  savePreference(RECENT_KEY, JSON.stringify(next))
}

const mediaIcons = { VIDEO: Video, IMAGE: Image, UI_MOTION: MousePointer2 } as const

export function CommandSearchPalette({
  open, onOpenChange, onSelectAsset, onSelectTechnique, onSearch, onCapture, onOpenBasket,
}: CommandSearchProps) {
  const { copy, t, locale } = useCopy()
  const { setLocale } = useLocale()
  const input = useRef<HTMLInputElement>(null)
  const [internal, setInternal] = useState(false)
  const visible = open ?? internal
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useState<string[]>(() => readRecent())
  const change = useCallback((value: boolean) => {
    setInternal(value)
    onOpenChange?.(value)
  }, [onOpenChange])

  useEffect(() => {
    if (visible) setRecent(readRecent())
    else setQuery('')
    function keyboard(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey
        || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return
      if (!visible && document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      change(!visible)
    }
    window.addEventListener('keydown', keyboard, true)
    return () => window.removeEventListener('keydown', keyboard, true)
  }, [change, visible])

  const snapshot = useTaxonomySnapshot()
  const term = useDebouncedTerm(query)
  const ready = !!term && term === query.trim()
  const result = useQuery({
    queryKey: ['search', 'palette', term], enabled: visible && ready,
    queryFn: ({ signal }) => discoveryApi<SearchPage>(`/search?limit=7&query=${encodeURIComponent(term)}`, signal),
    gcTime: 0, retry: false,
  })
  const local = useMemo(() => query.trim() ? filterTechniques(snapshot.data?.techniques ?? [], query) : [], [snapshot.data, query])
  const page = ready && !result.isError ? result.data : undefined
  const combined = [...local, ...(page?.matchedTechniques ?? [])]
  const matches = [...new Map(combined.map(item => [item.id, item])).values()].slice(0, 7)

  const finish = (callback: (value: string) => void, value: string, record = false) => () => {
    if (record) saveRecent(value)
    change(false)
    callback(value)
  }

  return (
    <Dialog initialFocus={input} title={t('search')} open={visible} onClose={() => change(false)}>
      <Command label={t('search')} className="gl-command" shouldFilter={false} loop>
        <div className="gl-query gl-pal-in">
          <Search />
          <Command.Input ref={input} maxLength={256} placeholder={t('search_hint')} value={query} onValueChange={setQuery} />
        </div>
        <Command.List>
          {query.trim() && (
            <Command.Item value="search-all" onSelect={finish(onSearch, query.trim(), true)}>
              <Search /><span>{copy.searchAll} “{query.trim()}”</span><kbd>↵</kbd>
            </Command.Item>
          )}
          {!query.trim() && recent.length > 0 && (
            <Command.Group heading={copy.recentSearches}>
              {recent.map(item => (
                <Command.Item key={'recent-' + item} value={'recent-' + item} onSelect={finish(onSearch, item, true)}>
                  <Clock /><span>{item}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {!query.trim() && (
            <Command.Group heading={copy.quickActions}>
              {onCapture && (
                <Command.Item value="act-capture" onSelect={() => { change(false); onCapture() }}>
                  <Plus /><span>{t('capture')}</span><kbd>⌘V</kbd>
                </Command.Item>
              )}
              <Command.Item value="act-pure" onSelect={() => { change(false); pureGalleryStore.set(v => !v) }}>
                <Eye /><span>{t('pure_view')}</span>
              </Command.Item>
              {onOpenBasket && (
                <Command.Item value="act-basket" onSelect={() => { change(false); onOpenBasket() }}>
                  <ShoppingBasket /><span>{t('basket')}</span><kbd>B</kbd>
                </Command.Item>
              )}
              <Command.Item value="act-lang" onSelect={() => { change(false); setLocale(locale === 'en' ? 'zh-CN' : 'en') }}>
                <Globe /><span>{locale === 'en' ? '切换为简体中文' : 'Switch to English'}</span>
              </Command.Item>
              <Command.Item value="browse" onSelect={finish(onSearch, '')}>
                <Tags /><span>{copy.browse}</span>
              </Command.Item>
            </Command.Group>
          )}
          {!!matches.length && (
            <Command.Group heading={copy.techniques}>
              {matches.map(item => (
                <Command.Item key={item.id} value={'tag-' + item.id}
                  onSelect={finish(onSelectTechnique, item.id)}>
                  <Tags /><span>{names(item, locale)[0]}</span><small>{names(item, locale)[1]}</small>
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {!!page?.items.length && (
            <Command.Group heading={t('library')}>
              {page.items.map(item => {
                const Icon = mediaIcons[item.mediaType]
                return (
                  <Command.Item key={item.id} value={item.id} onSelect={finish(onSelectAsset, item.id)}>
                    <Icon /><span>{item.title || item.code}</span><small>{t(mediaLabels[item.mediaType])}</small>
                  </Command.Item>
                )
              })}
            </Command.Group>
          )}
          {query.trim() && (!ready || result.isFetching) && <Command.Loading>{copy.loading}</Command.Loading>}
          {ready && result.isError && <p role="alert">{t('request_failed')}</p>}
          {page && !page.items.length && !matches.length && <p role="status">{copy.noMatches} · {copy.tryAgain}</p>}
          {!!query && <Command.Item value="clear" onSelect={() => setQuery('')}>{copy.clear}</Command.Item>}
        </Command.List>
        <div className="gl-pfoot" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> {copy.paletteHintNav}</span>
          <span><kbd>↵</kbd> {copy.paletteHintOpen}</span>
          <span><kbd>Esc</kbd> {copy.close}</span>
        </div>
      </Command>
    </Dialog>
  )
}
