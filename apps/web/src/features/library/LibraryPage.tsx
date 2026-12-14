import {
  DOMAIN_MEDIA_APPLICABILITY, DomainSlugSchema, LicenseTypeSchema,
  type DomainSlug, type MediaType, type TechniqueDto,
} from '@glim/contracts'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { Minus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { discoveryApi, useDebouncedTerm, type GalleryAsset, type SearchPage } from '../search/api.js'
import { names, useCopy } from '../search/copy.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { AssetCard, type GalleryActions } from './AssetCard.js'
import { GalleryControls, usePureGallery } from './GalleryControls.js'
import { InlineSmartTagBar, ProposeTag } from './InlineSmartTagBar.js'
import '../search/search.css'

export function applicableDomains(media?: MediaType): readonly DomainSlug[] {
  return media ? DOMAIN_MEDIA_APPLICABILITY[media] : DomainSlugSchema.options
}

export interface LibraryPageProps extends GalleryActions {
  initialMedia?: MediaType
  initialDomain?: DomainSlug
  initialTechniqueId?: string
  initialQuery?: string
  onToggleTechniqueBasket?: (id: string) => void
}

function VirtualGallery({ items, pure, actions }: { items: GalleryAsset[]; pure: boolean; actions: GalleryActions }) {
  const container = useRef<HTMLDivElement>(null)
  const [{ width, top }, setLayout] = useState({ width: 1000, top: 0 })
  useLayoutEffect(() => {
    const node = container.current!
    function update() {
      const rect = node.getBoundingClientRect()
      const top = rect.top + window.scrollY
      setLayout(old => old.width === rect.width && old.top === top ? old : { width: rect.width, top })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    if (node.previousElementSibling) observer.observe(node.previousElementSibling)
    window.addEventListener('resize', update)
    return () => { observer.disconnect(); window.removeEventListener('resize', update) }
  }, [])
  const gap = 16
  const lanes = Math.min(5, Math.max(1, Math.floor((width + gap) / 252)))
  const size = (width - gap * (lanes - 1)) / lanes
  const virtual = useWindowVirtualizer({
    count: items.length, lanes, gap, overscan: lanes * 2, scrollMargin: top,
    getItemKey: index => items[index]!.id,
    estimateSize: index => {
      const item = items[index]!
      return size * (item.height && item.width ? item.height / item.width : 0.75) + (pure ? 0 : 72)
    },
  })
  useLayoutEffect(() => { virtual.measure() }, [virtual, size, pure])
  return (
    <div ref={container} className="gl-masonry" style={{ height: virtual.getTotalSize() }}>
      {virtual.getVirtualItems().map(cell => <div className="gl-cell" key={cell.key} data-index={cell.index}
        ref={virtual.measureElement} style={{ width: size, left: (size + gap) * cell.lane,
          transform: `translateY(${cell.start - top}px)` }}>
        <AssetCard asset={items[cell.index]!} pure={pure} {...actions} />
      </div>)}
    </div>
  )
}

const licenses = { INTERNAL_ORIGINAL: 'internal_original', COMMERCIAL: 'commercial',
  EXTERNAL_INSPIRATION: 'external_inspiration', CONFIDENTIAL: 'confidential' } as const
const blankFacets = { useTags: '', styleTags: '', licenseType: '' }

export function LibraryPage({ initialMedia, initialDomain, initialTechniqueId, initialQuery = '',
  onToggleTechniqueBasket, ...actions }: LibraryPageProps) {
  const { locale, t, copy } = useCopy()
  const view = usePureGallery()
  const [media, setMedia] = useState(initialMedia)
  const [domain, setDomain] = useState(initialDomain && applicableDomains(initialMedia).includes(initialDomain)
    ? initialDomain : undefined)
  const [selected, setSelected] = useState(initialTechniqueId)
  const [excluded, setExcluded] = useState<string[]>([])
  const [query, setQuery] = useState(initialQuery)
  const [sort, setSort] = useState('relevance')
  const [facets, setFacets] = useState(blankFacets)
  const [expanded, setExpanded] = useState(false)
  const snapshot = useTaxonomySnapshot()
  const domains = snapshot.data?.domains ?? []
  const techniques = snapshot.data?.techniques ?? []
  const active = techniques.find(item => item.id === selected)
  const slug = active ? domains.find(item => item.id === active.domainId)?.slug : domain
  const domainId = domains.find(item => item.slug === slug)?.id
  const term = useDebouncedTerm(query)
  const uses = useDebouncedTerm(facets.useTags)
  const styles = useDebouncedTerm(facets.styleTags)
  const params = new URLSearchParams({ sort, limit: '36' })
  if (term) params.set('query', term)
  if (media) params.set('mediaType', media)
  if (slug) params.set('domains', slug)
  if (selected) params.set('techniqueIds', selected)
  for (const id of excluded) params.append('excludeTechniqueIds', id)
  for (const [key, value] of [['useTags', uses], ['styleTags', styles]] as const) {
    for (const tag of value.split(/[,，]/).map(s => s.trim()).filter(Boolean)) params.append(key, tag)
  }
  if (facets.licenseType) params.set('licenseType', facets.licenseType)
  const search = useInfiniteQuery({
    queryKey: ['search', 'library', params.toString()], initialPageParam: '',
    queryFn: ({ signal, pageParam }) => discoveryApi<SearchPage>(
      `/search?${params}${pageParam ? '&cursor=' + encodeURIComponent(pageParam) : ''}`, signal),
    getNextPageParam: last => last.nextCursor, gcTime: 0, retry: false,
  })
  const first = search.data?.pages[0]
  const items = [...new Map(search.data?.pages.flatMap(page => page.items.map(item => [item.id, item] as const))).values()]
  function reset() {
    setQuery(''); setDomain(undefined); setSelected(undefined); setExcluded([])
    setMedia(undefined); setFacets(blankFacets); setSort('relevance')
  }
  function choose(id: string) {
    const item = techniques.find(row => row.id === id)
    const next = domains.find(row => row.id === item?.domainId)?.slug
    if (next && !applicableDomains(media).includes(next)) setMedia(undefined)
    setSelected(id)
    setDomain(next)
    setExcluded(current => current.filter(other => other !== id))
    setQuery('')
  }
  function pill(item: TechniqueDto) {
    const label = names(item, locale)[0]
    const omit = excluded.includes(item.id)
    return <span className="gl-technique" key={item.id} data-excluded={omit}>
      <button aria-pressed={selected === item.id} onClick={() =>
        selected === item.id ? setSelected(undefined) : choose(item.id)}>{label}</button>
      <button aria-pressed={omit} aria-label={(omit ? copy.include : copy.exclude) + ' ' + label}
        onClick={() => {
          if (selected === item.id) setSelected(undefined)
          setExcluded(omit ? excluded.filter(id => id !== item.id) : [...excluded, item.id])
        }}>{omit ? <X /> : <Minus />}</button>
    </span>
  }
  return <div className="page gl-library">
    <header className="gl-filters">
      <div className="gl-line gl-heading">
        <h1>{t('library')}</h1>
        <label className="gl-query"><Search /><input type="search" aria-label={t('search')} maxLength={256}
          value={query} placeholder={copy.search} onChange={event => setQuery(event.target.value)} /></label>
      </div>
      <GalleryControls {...view} media={media} setMedia={next => {
        setMedia(next)
        if (slug && !applicableDomains(next).includes(slug)) { setDomain(undefined); setSelected(undefined) }
        setExcluded([])
      }} />
      <div className="gl-line gl-domains" role="group" aria-label={t('domains')}>
        {applicableDomains(media).map(value =>
          <button className="gl-pill" data-domain={value} key={value} aria-expanded={value === slug}
            aria-pressed={value === slug} onClick={() => {
              setDomain(value === slug ? undefined : value); setSelected(undefined)
            }}><i className="domain-dot" />{t(value)}</button>)}
        <button className="gl-pill" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <SlidersHorizontal />{copy.filters}
        </button>
      </div>
      {(slug || excluded.length > 0) && <div className="gl-line">
        {techniques.filter(row => row.domainId === domainId || excluded.includes(row.id)).map(pill)}
      </div>}
      {expanded && <div className="gl-form gl-facets">
        {(['useTags', 'styleTags'] as const).map(key => <label key={key}>{key === 'useTags' ? copy.uses : copy.styles}
          <input value={facets[key]} placeholder={copy.tagsHint} maxLength={128}
            onChange={event => setFacets({ ...facets, [key]: event.target.value })} />
        </label>)}
        <label>{copy.license}<select value={facets.licenseType}
          onChange={event => setFacets({ ...facets, licenseType: event.target.value })}>
          <option value="">{copy.all}</option>
          {LicenseTypeSchema.options.map(value => <option key={value} value={value}>{t(licenses[value])}</option>)}
        </select></label>
      </div>}
      {snapshot.isError && <button className="gl-link" onClick={() => void snapshot.refetch()}>{t('retry')}</button>}
      {!!first?.matchedTechniques.length && <div className="gl-line">{copy.matches}
        {first.matchedTechniques.map(pill)}
      </div>}
      {active && <InlineSmartTagBar key={active.id} technique={active} techniques={techniques} domains={domains}
        onSelectTechnique={choose} onSelectAsset={actions.onSelectAsset} onToggleBasket={actions.onToggleBasket}
        onToggleTechniqueBasket={onToggleTechniqueBasket} />}
      <div className="gl-line gl-results">
        <span role="status">{first ? `${first.totalCount} ${copy.results}` : search.isPending ? copy.loading : null}</span>
        {!active && !!domains.length && <ProposeTag domains={domains} domainId={domainId} />}
        <button className="gl-link" onClick={reset}>{copy.reset}</button>
        <select aria-label={copy.sort} value={sort} onChange={event => setSort(event.target.value)}>
          {(['relevance', 'newest', 'citations', 'featured'] as const).map(key =>
            <option value={key} key={key}>{copy[key]}</option>)}
        </select>
      </div>
    </header>
    {search.isError ? <p role="alert">{t('request_failed')} <button className="gl-link"
      onClick={() => void search.refetch()}>{t('retry')}</button></p>
      : first && !items.length ? <section className="empty-state"><h2>{copy.noMatches}</h2><p>{copy.tryAgain}</p>
        <button className="btn secondary" onClick={reset}>{copy.browse}</button></section>
      : <VirtualGallery items={items} pure={view.pure} actions={actions} />}
    {search.hasNextPage && <button className="btn secondary gl-more" disabled={search.isFetchingNextPage}
      onClick={() => void search.fetchNextPage()}>{search.isFetchingNextPage ? copy.loading : copy.more}</button>}
  </div>
}
