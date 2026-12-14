import { useQuery } from '@tanstack/react-query'
import { Command } from 'cmdk'
import { ArrowUpRight, Search, Tags } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Dialog } from '../../components/ui/Dialog.js'
import { mediaLabels } from '../../layouts/navigation.js'
import { discoveryApi, useDebouncedTerm, type SearchPage } from './api.js'
import { names, useCopy } from './copy.js'
import { filterTechniques, useTaxonomySnapshot } from './useTaxonomySnapshot.js'
import './search.css'

export interface CommandSearchProps {
  onSelectAsset: (id: string) => void
  onSelectTechnique: (id: string) => void
  onSearch: (term: string) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function CommandSearchPalette({ open, onOpenChange, onSelectAsset, onSelectTechnique, onSearch }: CommandSearchProps) {
  const { copy, t, locale } = useCopy()
  const [internal, setInternal] = useState(false)
  const visible = open ?? internal
  const [query, setQuery] = useState('')
  const change = useCallback((value: boolean) => {
    setInternal(value)
    onOpenChange?.(value)
  }, [onOpenChange])
  useEffect(() => {
    if (!visible) setQuery('')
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
  const local = useMemo(() => filterTechniques(snapshot.data?.techniques ?? [], query), [snapshot.data, query])
  const page = ready && !result.isError ? result.data : undefined
  const combined = [...local, ...(page?.matchedTechniques ?? [])]
  const matches = [...new Map(combined.map(item => [item.id, item])).values()].slice(0, 7)
  const finish = (callback: (value: string) => void, value: string) => () => { change(false); callback(value) }
  return (
    <Dialog title={t('search')} open={visible} onClose={() => change(false)}>
      <Command label={t('search')} className="gl-command" shouldFilter={false} loop>
        <div className="gl-query">
          <Search /><Command.Input autoFocus maxLength={256} placeholder={copy.search} value={query} onValueChange={setQuery} />
        </div>
        <Command.List>
          {!!matches.length && <Command.Group heading={copy.techniques}>
            {matches.map(item => <Command.Item key={item.id} value={'tag-' + item.id}
              onSelect={finish(onSelectTechnique, item.id)}>
              <Tags />{names(item, locale)[0]} <small>{names(item, locale)[1]}</small>
            </Command.Item>)}
          </Command.Group>}
          {!!page?.items.length && <Command.Group heading={t('library')}>
            {page.items.map(item => <Command.Item key={item.id} value={item.id} onSelect={finish(onSelectAsset, item.id)}>
              {item.title || item.code}<small>{t(mediaLabels[item.mediaType])}</small>
            </Command.Item>)}
          </Command.Group>}
          {query.trim() && (!ready || result.isFetching) && <Command.Loading>{copy.loading}</Command.Loading>}
          {ready && result.isError && <p role="alert">{t('request_failed')}</p>}
          {!query.trim() && <p>{copy.searchHelp}</p>}
          {page && !page.items.length && !matches.length && <p role="status">{copy.noMatches} · {copy.tryAgain}</p>}
          {query.trim() && <Command.Item value="search-all" onSelect={finish(onSearch, query.trim())}>
            <ArrowUpRight />{copy.searchAll} “{query.trim()}”
          </Command.Item>}
          <Command.Item value="browse" onSelect={finish(onSearch, '')}>{copy.browse}</Command.Item>
          {!!query && <Command.Item value="clear" onSelect={() => setQuery('')}>{copy.clear}</Command.Item>}
        </Command.List>
      </Command>
    </Dialog>
  )
}
