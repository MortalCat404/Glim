import { Popover } from '@base-ui/react/popover'
import {
  DOMAIN_MEDIA_APPLICABILITY, DomainSlugSchema, LicenseTypeSchema,
  type DomainSlug, type LicenseType, type MediaType, type TechniqueDto,
} from '@glim/contracts'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { Minus, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
  onCapture?: () => void
  onToggleTechniqueBasket?: (id: string) => void
}

function VirtualGallery({ items, pure, media, actions }: {
  items: GalleryAsset[]; pure: boolean; media?: MediaType | undefined; actions: GalleryActions
}) {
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
  const gap = pure ? 10 : 16
  const minWidth = media === 'VIDEO' ? 300 : pure ? 240 : 252
  const lanes = Math.min(5, Math.max(1, Math.floor((width + gap) / minWidth)))
  const size = (width - gap * (lanes - 1)) / lanes
  const fixedRatio = media === 'VIDEO' ? '16 / 9' : media === 'UI_MOTION' ? '4 / 3' : undefined
  const virtual = useWindowVirtualizer({
    count: items.length, lanes, gap, overscan: lanes * 2, scrollMargin: top,
    getItemKey: index => items[index]!.id,
    estimateSize: index => {
      const item = items[index]!
      const aspect = media === 'VIDEO' ? 9 / 16 : media === 'UI_MOTION' ? 0.75
        : (item.height && item.width ? item.height / item.width : 0.75)
      return size * aspect + (pure ? 0 : 58)
    },
  })
  useLayoutEffect(() => { virtual.measure() }, [virtual, size, pure, media])
  return (
    <div ref={container} className="gl-masonry" style={{ height: virtual.getTotalSize() }}>
      {virtual.getVirtualItems().map(cell => (
        <div className="gl-cell" key={cell.key} data-index={cell.index} ref={virtual.measureElement}
          style={{ width: size, left: (size + gap) * cell.lane, transform: `translateY(${cell.start - top}px)` }}>
          <AssetCard asset={items[cell.index]!} pure={pure} {...(fixedRatio && { ratio: fixedRatio })} {...actions} />
        </div>
      ))}
    </div>
  )
}

const licenses = {
  INTERNAL_ORIGINAL: 'internal_original',
  COMMERCIAL: 'commercial',
  EXTERNAL_INSPIRATION: 'external_inspiration',
  CONFIDENTIAL: 'confidential',
} as const

interface FacetState {
  uses: string[]
  styles: string[]
  customUse: string
  customStyle: string
  licenseType: LicenseType | ''
}
const blankFacets: FacetState = { uses: [], styles: [], customUse: '', customStyle: '', licenseType: '' }

function toggleArray(list: string[], value: string) {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

export function LibraryPage({
  initialMedia, initialDomain, initialTechniqueId, initialQuery = '',
  onCapture, onToggleTechniqueBasket, ...actions
}: LibraryPageProps) {
  const { locale, t, copy } = useCopy()
  const view = usePureGallery()
  const [media, setMedia] = useState(initialMedia)
  const [selectedDomains, setSelectedDomains] = useState<DomainSlug[]>(() =>
    initialDomain && applicableDomains(initialMedia).includes(initialDomain) ? [initialDomain] : [],
  )
  const [selected, setSelected] = useState(initialTechniqueId)
  useEffect(() => {
    if (initialTechniqueId) window.scrollTo?.({ top: 0 })
  }, [initialTechniqueId])
  const [excluded, setExcluded] = useState<string[]>([])
  const [query, setQuery] = useState(initialQuery)
  const [sort, setSort] = useState('featured')
  const [facets, setFacets] = useState<FacetState>(blankFacets)
  const [facetOpen, setFacetOpen] = useState(false)
  const snapshot = useTaxonomySnapshot()
  const domains = snapshot.data?.domains ?? []
  const techniques = snapshot.data?.techniques ?? []
  const active = techniques.find(item => item.id === selected)
  const activeDomainSlug = active ? domains.find(item => item.id === active.domainId)?.slug : undefined
  const effectiveDomains = activeDomainSlug
    ? [activeDomainSlug]
    : selectedDomains
  const effectiveDomainIds = new Set(domains.filter(item => effectiveDomains.includes(item.slug)).map(item => item.id))
  const primaryDomainId = effectiveDomains.length === 1 ? domains.find(item => item.slug === effectiveDomains[0])?.id : undefined

  const term = useDebouncedTerm(query)
  const customUses = useDebouncedTerm(facets.customUse)
  const customStyles = useDebouncedTerm(facets.customStyle)
  const allUses = [...new Set([...facets.uses, ...customUses.split(/[,，]/).map(s => s.trim()).filter(Boolean)])]
  const allStyles = [...new Set([...facets.styles, ...customStyles.split(/[,，]/).map(s => s.trim()).filter(Boolean)])]
  const activeFacetCount = allUses.length + allStyles.length + (facets.licenseType ? 1 : 0)

  const params = new URLSearchParams({ sort, limit: '36' })
  if (term) params.set('query', term)
  if (media) params.set('mediaType', media)
  for (const slug of effectiveDomains) params.append('domains', slug)
  if (selected) params.set('techniqueIds', selected)
  for (const id of excluded) params.append('excludeTechniqueIds', id)
  for (const tag of allUses) params.append('useTags', tag)
  for (const tag of allStyles) params.append('styleTags', tag)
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
    setQuery(''); setSelectedDomains([]); setSelected(undefined); setExcluded([])
    setMedia(undefined); setFacets(blankFacets); setSort('featured')
  }
  function choose(id: string) {
    const item = techniques.find(row => row.id === id)
    const next = domains.find(row => row.id === item?.domainId)?.slug
    if (next && !applicableDomains(media).includes(next)) setMedia(undefined)
    setSelected(id)
    setSelectedDomains(next ? [next] : [])
    setExcluded(current => current.filter(other => other !== id))
    setQuery('')
  }
  function pill(item: TechniqueDto) {
    const label = names(item, locale)[0]
    const omit = excluded.includes(item.id)
    return (
      <span className="gl-technique" key={item.id} data-excluded={omit}>
        <button type="button" aria-pressed={selected === item.id} onClick={() =>
          selected === item.id ? setSelected(undefined) : choose(item.id)}>{label}</button>
        <button type="button" aria-pressed={omit} aria-label={(omit ? copy.include : copy.exclude) + ' ' + label}
          onClick={() => {
            if (selected === item.id) setSelected(undefined)
            setExcluded(omit ? excluded.filter(id => id !== item.id) : [...excluded, item.id])
          }}>{omit ? <X /> : <Minus />}</button>
      </span>
    )
  }

  return (
    <div className="page gl-library">
      <header className="gl-filters gl-sticky-bar">
        <div className="gl-line gl-r1">
          <GalleryControls {...view} media={media} setMedia={next => {
            setMedia(next)
            const allowed = applicableDomains(next)
            setSelectedDomains(prev => prev.filter(slug => allowed.includes(slug)))
            if (activeDomainSlug && !allowed.includes(activeDomainSlug)) setSelected(undefined)
            setExcluded([])
          }} />
          <label className="gl-query gl-inline-query">
            <Search />
            <input type="search" aria-label={t('search')} maxLength={256}
              value={query} placeholder={copy.search} onChange={event => setQuery(event.target.value)} />
          </label>
        </div>

        <div className="gl-line gl-domains" role="group" aria-label={t('domains')}>
          {applicableDomains(media).map(value => {
            const pressed = effectiveDomains.includes(value)
            return (
              <button type="button" className="gl-pill" data-domain={value} key={value}
                aria-expanded={pressed} aria-pressed={pressed} onClick={() => {
                  setSelected(undefined)
                  setSelectedDomains(prev => prev.includes(value) ? prev.filter(s => s !== value) : [...prev, value])
                }}><i className="domain-dot" />{t(value)}</button>
            )
          })}
          <div className="gl-line gl-bar-right">
            <Popover.Root open={facetOpen} onOpenChange={setFacetOpen}>
              <Popover.Trigger render={
                <button type="button" className={activeFacetCount > 0 ? 'gl-pill is-active' : 'gl-pill'}
                  aria-expanded={facetOpen}>
                  <SlidersHorizontal />{copy.filters}{activeFacetCount > 0 ? ` · ${activeFacetCount}` : ''}
                </button>
              } />
              <Popover.Portal>
                <Popover.Positioner className="popover-positioner" sideOffset={8} align="end">
                  <Popover.Popup className="gl-fpanel">
                    <div className="gl-fgrp">
                      <span>{copy.uses}</span>
                      <div className="gl-fchips">
                        {copy.usePresets.map(tag => (
                          <button type="button" key={tag} className="gl-pill sm"
                            aria-pressed={facets.uses.includes(tag)}
                            onClick={() => setFacets(f => ({ ...f, uses: toggleArray(f.uses, tag) }))}>
                            {tag}
                          </button>
                        ))}
                        <input className="gl-finput" value={facets.customUse} placeholder={copy.tagsHint} maxLength={128}
                          aria-label={copy.uses} onChange={e => setFacets(f => ({ ...f, customUse: e.target.value }))} />
                      </div>
                    </div>
                    <div className="gl-fgrp">
                      <span>{copy.styles}</span>
                      <div className="gl-fchips">
                        {copy.stylePresets.map(tag => (
                          <button type="button" key={tag} className="gl-pill sm"
                            aria-pressed={facets.styles.includes(tag)}
                            onClick={() => setFacets(f => ({ ...f, styles: toggleArray(f.styles, tag) }))}>
                            {tag}
                          </button>
                        ))}
                        <input className="gl-finput" value={facets.customStyle} placeholder={copy.tagsHint} maxLength={128}
                          aria-label={copy.styles} onChange={e => setFacets(f => ({ ...f, customStyle: e.target.value }))} />
                      </div>
                    </div>
                    <div className="gl-fgrp">
                      <span>{copy.license}</span>
                      <div className="gl-fchips">
                        {LicenseTypeSchema.options.map(value => (
                          <button type="button" key={value} className="gl-pill sm"
                            aria-pressed={facets.licenseType === value}
                            onClick={() => setFacets(f => ({ ...f, licenseType: f.licenseType === value ? '' : value }))}>
                            {t(licenses[value])}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="gl-ffoot">
                      <span className="gl-fcount">{first ? `${first.totalCount} ${copy.results}` : ''}</span>
                      <button type="button" className="btn ghost sm" onClick={() => setFacets(blankFacets)}>{copy.reset}</button>
                      <button type="button" className="btn sm" onClick={() => setFacetOpen(false)}>{copy.done}</button>
                    </div>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
            <select aria-label={copy.sort} className="gl-sort" value={sort} onChange={event => setSort(event.target.value)}>
              {(['featured', 'citations', 'newest', 'relevance'] as const).map(key =>
                <option value={key} key={key}>{copy[key]}</option>)}
            </select>
          </div>
        </div>

        {activeFacetCount > 0 && (
          <div className="gl-line gl-r2">
            {facets.uses.map(tag => (
              <button type="button" key={'u-' + tag} className="gl-pill sm is-active"
                onClick={() => setFacets(f => ({ ...f, uses: f.uses.filter(x => x !== tag) }))}>
                {copy.uses}: {tag} <X />
              </button>
            ))}
            {facets.styles.map(tag => (
              <button type="button" key={'s-' + tag} className="gl-pill sm is-active"
                onClick={() => setFacets(f => ({ ...f, styles: f.styles.filter(x => x !== tag) }))}>
                {copy.styles}: {tag} <X />
              </button>
            ))}
            {facets.licenseType && (
              <button type="button" className="gl-pill sm is-active"
                onClick={() => setFacets(f => ({ ...f, licenseType: '' }))}>
                {copy.license}: {t(licenses[facets.licenseType])} <X />
              </button>
            )}
            <button type="button" className="gl-link" onClick={reset}>{copy.reset}</button>
          </div>
        )}

        {snapshot.isError && <button type="button" className="gl-link" onClick={() => void snapshot.refetch()}>{t('retry')}</button>}
        {!!first?.matchedTechniques.length && (
          <div className="gl-line">
            <span className="gl-meta-label">{copy.matches}</span>
            {first.matchedTechniques.map(pill)}
          </div>
        )}
      </header>

      {(effectiveDomains.length > 0 || excluded.length > 0) && (
        <div className="gl-subtechs">
          {effectiveDomains.length === 1 && (
            <span className="gl-subtech-dom">{t(effectiveDomains[0]!)} ›</span>
          )}
          <div className="gl-line">
            {techniques.filter(row => effectiveDomainIds.has(row.domainId) || excluded.includes(row.id)).map(pill)}
          </div>
          {!active && !!domains.length && <ProposeTag domains={domains} domainId={primaryDomainId} />}
        </div>
      )}

      {active && (
        <div className="gl-knowledge-wrap">
          <InlineSmartTagBar key={active.id} technique={active} techniques={techniques} domains={domains}
            onSelectTechnique={choose} onSelectAsset={actions.onSelectAsset} onToggleBasket={actions.onToggleBasket}
            onToggleTechniqueBasket={onToggleTechniqueBasket} />
        </div>
      )}

      <div className="gl-line gl-results-bar">
        <span role="status">{first ? `${first.totalCount} ${copy.results}` : search.isPending ? copy.loading : null}</span>
        {!effectiveDomains.length && !active && !!domains.length && <ProposeTag domains={domains} />}
        {(query || media || effectiveDomains.length > 0 || selected || excluded.length > 0 || activeFacetCount > 0) && (
          <button type="button" className="gl-link" onClick={reset}>{copy.reset}</button>
        )}
      </div>

      {search.isError ? (
        <p role="alert">{t('request_failed')} <button type="button" className="gl-link"
          onClick={() => void search.refetch()}>{t('retry')}</button></p>
      ) : first && !items.length ? (
        <section className="empty-state">
          <h2>{copy.noMatches}</h2>
          <p>{copy.tryAgain}</p>
          <div className="gl-line">
            <button type="button" className="btn secondary" onClick={reset}>{copy.browse}</button>
            {onCapture && <button type="button" className="btn primary" onClick={onCapture}><Plus />{t('capture')}</button>}
          </div>
        </section>
      ) : (
        <VirtualGallery items={items} pure={view.pure} media={media} actions={actions} />
      )}
      {search.hasNextPage && (
        <button type="button" className="btn secondary gl-more" disabled={search.isFetchingNextPage}
          onClick={() => void search.fetchNextPage()}>
          {search.isFetchingNextPage ? copy.loading : copy.more}
        </button>
      )}
    </div>
  )
}
