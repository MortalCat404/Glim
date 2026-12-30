import { Popover } from '@base-ui/react/popover'
import {
  DOMAIN_MEDIA_APPLICABILITY, LicenseTypeSchema,
  type AssetOrigin, type DomainSlug, type LicenseType, type Locale, type MediaType, type TechniqueDto,
} from '@glim/contracts'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { ArrowUp, Minus, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { FilterChip } from '../../components/ui/Badge.js'
import { Select } from '../../components/ui/Select.js'
import { compactQuery, useMediaQuery } from '../../lib/useMediaQuery.js'
import { DOMAIN_DISPLAY_ORDER, domainList, sorts, validateFilters, type Filters } from '../../layouts/navigation.js'
import type { DetailNavItem } from '../detail/AssetDetailDrawer.js'
import {
  buildFacetCriteria, discoveryApi, galleryCache, useDebouncedTerm,
  type GalleryAsset, type SearchFacets, type SearchPage,
} from '../search/api.js'
import { formatFacetTag, names, parseFacetTags, stylePresets, useCopy, usePresets } from '../search/copy.js'
import { pendingLibraryUpdates } from '../search/useDomainEventsInvalidation.js'
import { populatedDomainSlugs, useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { AssetCard, type GalleryActions } from './AssetCard.js'
import { aboveViewport, canPrefetch, galleryLayout, librarySearchPath, needsNextPage, overscanRows, reserveTextSlot } from './gallery-feed.js'
import { GalleryControls, GalleryViewToggle, usePureGallery } from './GalleryControls.js'
import { InlineSmartTagBar, ProposeTag, ProposeTagDialog } from './InlineSmartTagBar.js'
import '../search/search.css'

export function applicableDomains(media?: MediaType): readonly DomainSlug[] {
  return media ? DOMAIN_MEDIA_APPLICABILITY[media] : DOMAIN_DISPLAY_ORDER
}

export interface LibraryPageProps extends GalleryActions {
  filters?: Filters
  onFiltersChange?: (search: Filters) => void
  initialMedia?: MediaType
  initialDomain?: DomainSlug
  initialTechniqueId?: string
  initialQuery?: string
  onCapture?: () => void
  onToggleTechniqueBasket?: (id: string) => void
  onSyncNav?: (items: readonly DetailNavItem[], onReachEnd?: () => void) => void
}

function scrollToTop() {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
}

function BackToTop() {
  const { copy } = useCopy()
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let shown = false
    function update() {
      const next = window.scrollY > window.innerHeight * 1.5
      if (shown === next) return
      shown = next
      setVisible(next)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [])
  // Keep the fixed button outside the gallery's inline-size containment.
  return visible && createPortal(
    <button type="button" className="gl-back-top" aria-label={copy.backToTop}
      title={copy.backToTop} onClick={scrollToTop}><ArrowUp aria-hidden /></button>, document.body,
  )
}

function NewAssets({ refresh }: { refresh: () => void }) {
  const { copy } = useCopy()
  const pending = useSyncExternalStore(pendingLibraryUpdates.subscribe, pendingLibraryUpdates.getSnapshot, () => false)
  return pending && <button className="gl-new-assets" type="button" onClick={() => {
    pendingLibraryUpdates.clear()
    scrollToTop()
    refresh()
  }}><ArrowUp aria-hidden />{copy.newAssets}</button>
}

function VirtualGallery({ items, pure, media, actions, loading, onLookahead }: {
  items: GalleryAsset[]; pure: boolean; media?: MediaType | undefined; actions: GalleryActions
  loading: boolean; onLookahead: (() => void) | undefined
}) {
  const container = useRef<HTMLDivElement>(null)
  const deferActions = useMediaQuery('(hover: hover) and (pointer: fine)')
  const [{ width, top, viewport }, setLayout] = useState({ width: 1000, top: 0, viewport: 0 })
  useLayoutEffect(() => {
    const node = container.current!
    function update() {
      const rect = node.getBoundingClientRect()
      const top = rect.top + window.scrollY
      const viewport = window.innerHeight
      setLayout(old => old.width === rect.width && old.top === top && old.viewport === viewport
        ? old : { width: rect.width, top, viewport })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    if (node.parentElement) observer.observe(node.parentElement)
    window.addEventListener('resize', update)
    return () => { observer.disconnect(); window.removeEventListener('resize', update) }
  }, [])
  const { lanes, gap, size, estimate, skeletons } = galleryLayout(width, pure, media)
  const getItemKey = useCallback((index: number) => items[index]!.id, [items])
  const virtual = useWindowVirtualizer({
    count: items.length, lanes, gap, overscan: overscanRows, scrollMargin: top,
    getItemKey, estimateSize: index => estimate(items[index]!),
  })
  useLayoutEffect(() => { virtual.shouldAdjustScrollPositionOnItemSizeChange = aboveViewport }, [virtual])
  useLayoutEffect(() => { virtual.measure() }, [virtual, size, pure, media])
  const cells = virtual.getVirtualItems()
  const height = virtual.getTotalSize()
  const nearEnd = viewport > 0 && needsNextPage(cells.at(-1)?.index ?? -1, items.length, lanes, height, viewport)
  useEffect(() => {
    if (nearEnd) onLookahead?.()
  }, [nearEnd, onLookahead])
  const placeholders = loading ? skeletons(virtual.measurementsCache, top) : []
  const extent = Math.max(height, ...placeholders.map(card => card.top + card.height))
  return (
    <div ref={container} className="gl-masonry" aria-busy={loading} style={{ height: extent }}>
      {cells.map(cell => {
        const asset = items[cell.index]!
        const style = { width: size, left: (size + gap) * cell.lane, transform: `translateY(${cell.start - top}px)` }
        if (reserveTextSlot(asset, cell.index, virtual.range)) {
          return <div key={cell.key} className="gl-cell" data-index={cell.index} aria-hidden="true"
            style={{ ...style, height: cell.size }} />
        }
        return (
          <div className="gl-cell" key={cell.key} data-index={cell.index} ref={virtual.measureElement} style={style}>
            <AssetCard asset={asset} pure={pure} deferActions={deferActions} {...actions} />
          </div>
        )
      })}
      {placeholders.map((style, index) => (
        <div key={index} aria-hidden="true" className="gl-skeleton" style={style} />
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
  origin: AssetOrigin | ''
  uses: string[]
  styles: string[]
  customUse: string
  customStyle: string
  licenseType: LicenseType | ''
}
const blankFacets: FacetState = { origin: '', uses: [], styles: [], customUse: '', customStyle: '', licenseType: '' }

function fromSearch(filters: Filters, locale: Locale) {
  const display = (slug: string) => formatFacetTag(slug, locale)
  const uses = filters.useTags ?? []
  const styles = filters.styleTags ?? []
  const isUse = (value: string) => usePresets.some(tag => tag.slug === value)
  const isStyle = (value: string) => stylePresets.some(tag => tag.slug === value)
  return {
    media: filters.media, selected: filters.technique, excluded: filters.exclude ?? [],
    selectedDomains: domainList(filters.domain),
    sort: filters.sort ?? 'featured', query: filters.q ?? '',
    facets: {
      origin: filters.origin ?? '',
      uses: uses.filter(isUse), styles: styles.filter(isStyle),
      customUse: uses.filter(value => !isUse(value)).map(display).join(', '),
      customStyle: styles.filter(value => !isStyle(value)).map(display).join(', '),
      licenseType: filters.licenseType ?? '',
    } as FacetState,
  }
}

function toSearch(state: ReturnType<typeof fromSearch>) {
  const { media, selectedDomains, selected, excluded, query, facets, sort } = state
  return validateFilters({
    media, origin: facets.origin || undefined, domain: selectedDomains, technique: selected, exclude: excluded, q: query,
    sort: sort === 'featured' ? undefined : sort, licenseType: facets.licenseType,
    useTags: [...facets.uses, ...parseFacetTags(facets.customUse)], styleTags: [...facets.styles, ...parseFacetTags(facets.customStyle)],
  })
}

function toggleArray(list: string[], value: string) {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

export function LibraryPage({
  filters, onFiltersChange, initialMedia, initialDomain, initialTechniqueId, initialQuery = '',
  onCapture, onToggleTechniqueBasket, onSyncNav, ...actions
}: LibraryPageProps) {
  const { locale, t, copy } = useCopy()
  const view = usePureGallery()
  const compact = useMediaQuery(compactQuery)
  const [proposing, setProposing] = useState(false)
  const route = filters ?? validateFilters({
    media: initialMedia, domain: initialDomain, technique: initialTechniqueId, q: initialQuery,
  })
  const routeKey = JSON.stringify(route)
  const [previousRoute, setPreviousRoute] = useState(routeKey)
  const [state, setState] = useState(() => fromSearch(route, locale))
  // Keep raw input (including trailing spaces and commas) across our own URL updates.
  // Sidebar links and history navigation replace the entire filter state.
  if (routeKey !== previousRoute) {
    setPreviousRoute(routeKey)
    if (JSON.stringify(toSearch(state)) !== routeKey) setState(fromSearch(route, locale))
  }
  function change(patch: Partial<Omit<typeof state, 'media' | 'selected'>> & {
    media?: MediaType | undefined; selected?: string | undefined
  }) {
    const next = { ...state, ...patch }
    setState(next)
    onFiltersChange?.(toSearch(next))
  }
  const { media, selectedDomains, selected, excluded, query, sort, facets } = state
  function setFacets(update: FacetState | ((prev: FacetState) => FacetState)) {
    change({ facets: typeof update === 'function' ? update(facets) : update })
  }
  const [facetOpen, setFacetOpen] = useState(false)
  const snapshot = useTaxonomySnapshot()
  const domains = snapshot.data?.domains ?? []
  const techniques = snapshot.data?.techniques ?? []
  const populatedDomains = populatedDomainSlugs(snapshot.data)
  const proposableDomains = populatedDomains ? domains.filter(item => populatedDomains.has(item.slug)) : domains
  const visibleDomains = DOMAIN_DISPLAY_ORDER.filter(slug => !populatedDomains || populatedDomains.has(slug))
  const active = techniques.find(item => item.id === selected)
  const activeDomainSlug = active ? domains.find(item => item.id === active.domainId)?.slug : undefined
  useEffect(() => {
    if (!activeDomainSlug || route.pick) return
    if (selectedDomains.length === 1 && selectedDomains[0] === activeDomainSlug) return
    change({ selectedDomains: [activeDomainSlug] })
  }, [activeDomainSlug, selectedDomains, route.pick])
  const effectiveDomains = activeDomainSlug
    ? [activeDomainSlug]
    : selectedDomains
  const effectiveDomainIds = new Set(domains.filter(item => effectiveDomains.includes(item.slug)).map(item => item.id))
  const primaryDomainId = effectiveDomains.length === 1 ? domains.find(item => item.slug === effectiveDomains[0])?.id : undefined

  const term = useDebouncedTerm(query)
  const customUses = useDebouncedTerm(facets.customUse)
  const customStyles = useDebouncedTerm(facets.customStyle)
  const allUses = [...new Set([...facets.uses, ...parseFacetTags(customUses)])]
  const allStyles = [...new Set([...facets.styles, ...parseFacetTags(customStyles)])]
  const activeFacetCount = (facets.origin ? 1 : 0) + allUses.length + allStyles.length + (facets.licenseType ? 1 : 0)

  const filterCount = activeFacetCount + (compact
    ? effectiveDomains.length + excluded.length + Number(!!selected) + Number(!!query.trim()) : 0)

  const params = new URLSearchParams({ sort, limit: '36' })
  if (term) params.set('query', term)
  if (media) params.set('mediaType', media)
  if (facets.origin) params.set('origin', facets.origin)
  for (const slug of effectiveDomains) params.append('domains', slug)
  if (selected) params.set('techniqueIds', selected)
  for (const id of excluded) params.append('excludeTechniqueIds', id)
  for (const tag of allUses) params.append('useTags', tag)
  for (const tag of allStyles) params.append('styleTags', tag)
  if (facets.licenseType) params.set('licenseType', facets.licenseType)

  const facetCriteria = buildFacetCriteria({
    ...(term && { q: term }),
    ...(media && { media }),
    ...(facets.origin && { origin: facets.origin }),
    ...(effectiveDomains.length && { domain: effectiveDomains.length === 1 ? effectiveDomains[0]! : effectiveDomains }),
    ...(selected && { technique: selected }),
    ...(excluded.length && { exclude: excluded }),
    ...(allUses.length && { useTags: allUses }),
    ...(allStyles.length && { styleTags: allStyles }),
    ...(facets.licenseType && { licenseType: facets.licenseType }),
  })
  const facetsQuery = useQuery({
    queryKey: ['search', 'facets', facetCriteria],
    queryFn: ({ signal }) => discoveryApi<SearchFacets>(
      facetCriteria ? `/search/facets?${facetCriteria}` : '/search/facets',
      signal,
    ),
    enabled: facetOpen,
    ...galleryCache,
  })

  const criteria = params.toString()
  const previousCriteria = useRef(criteria)
  useLayoutEffect(() => {
    if (previousCriteria.current === criteria) return
    previousCriteria.current = criteria
    pendingLibraryUpdates.clear()
    window.scrollTo({ top: 0 })
  }, [criteria])
  const search = useInfiniteQuery({
    queryKey: ['search', 'library', criteria], initialPageParam: '',
    queryFn: ({ signal, pageParam }) => discoveryApi<SearchPage>(librarySearchPath(criteria, pageParam), signal),
    getNextPageParam: last => last.nextCursor, ...galleryCache,
  })
  const first = search.data?.pages[0]
  const cursor = search.data?.pages.at(-1)?.nextCursor
  const inFlight = useRef<{ criteria: string; cursor: string } | null>(null)
  const { fetchNextPage } = search
  const loadNext = useCallback(() => {
    if (!cursor || (inFlight.current?.criteria === criteria && inFlight.current.cursor === cursor)) return
    const request = { criteria, cursor }
    inFlight.current = request
    // Never cancel a concurrent authorization or archive refetch to append a page.
    void fetchNextPage({ cancelRefetch: false }).finally(() => {
      if (inFlight.current === request) inFlight.current = null
    })
  }, [criteria, cursor, fetchNextPage])
  const loading = search.isPending || search.isFetchingNextPage
  const items = useMemo(() => {
    const byId = new Map<string, GalleryAsset>()
    for (const page of search.data?.pages ?? []) for (const item of page.items) byId.set(item.id, item)
    return [...byId.values()]
  }, [search.data])
  const navList = useMemo(
    () => items.map(item => ({ id: item.id, title: item.title || item.code })),
    [items],
  )
  useEffect(() => { onSyncNav?.(navList, loadNext) }, [navList, loadNext, onSyncNav])

  function reset() {
    change(fromSearch({}, locale))
  }
  function choose(id: string) {
    const item = techniques.find(row => row.id === id)
    const next = domains.find(row => row.id === item?.domainId)?.slug
    change({
      selected: id, selectedDomains: next ? [next] : [], excluded: excluded.filter(other => other !== id), query: '',
    })
  }
  function pill(item: TechniqueDto) {
    const label = names(item, locale)[0]
    const omit = excluded.includes(item.id)
    return (
      <span className="gl-technique" key={item.id} data-excluded={omit}>
        <button type="button" aria-pressed={selected === item.id} onClick={() =>
          selected === item.id ? change({ selected: undefined }) : choose(item.id)}>{label}</button>
        <button type="button" aria-pressed={omit} aria-label={(omit ? copy.include : copy.exclude) + ' ' + label}
          onClick={() => {
            change({ selected: selected === item.id ? undefined : selected,
              excluded: omit ? excluded.filter(id => id !== item.id) : [...excluded, item.id] })
          }}>{omit ? <X /> : <Minus />}</button>
      </span>
    )
  }

  const localSearch = (
    <label className="gl-query gl-inline-query">
      <Search />
      <input type="search" aria-label={copy.filterResults} maxLength={256}
        value={query} placeholder={copy.filterResults} onChange={event => change({ query: event.target.value })} />
    </label>
  )
  const domainChips = (
    <>
      {visibleDomains.map(value => {
        const pressed = effectiveDomains.includes(value)
        return (
          <FilterChip data-domain={value} key={value}
            selected={pressed} onClick={() => {
              change({ selected: undefined, selectedDomains: pressed
                ? effectiveDomains.filter(s => s !== value) : [...effectiveDomains, value] })
            }}><i className="domain-dot" />{t(value)}</FilterChip>
        )
      })}
    </>
  )
  const techniqueFilters = <>
    {snapshot.isError && <button type="button" className="gl-link" onClick={() => void snapshot.refetch()}>{t('retry')}</button>}
    {!!first?.matchedTechniques.length && (
      <div className="gl-line">
        <span className="gl-meta-label">{copy.matches}</span>
        {first.matchedTechniques.map(pill)}
      </div>
    )}
    {(effectiveDomains.length > 0 || excluded.length > 0) && (
      <div className="gl-subtechs">
        {effectiveDomains.length === 1 && (
          <span className="gl-subtech-dom">{t(effectiveDomains[0]!)} ›</span>
        )}
        <div className="gl-line">
          {techniques.filter(row => effectiveDomainIds.has(row.domainId) || excluded.includes(row.id)).map(pill)}
        </div>
        {!compact && !active && !!proposableDomains.length && <ProposeTag domains={proposableDomains} domainId={primaryDomainId} />}
      </div>
    )}
  </>
  const filterMenu = (
    <Popover.Root open={facetOpen} onOpenChange={setFacetOpen}>
      <Popover.Trigger render={
        <button type="button" className={filterCount > 0 ? 'gl-pill is-active' : 'gl-pill'}
          aria-expanded={facetOpen}>
          <SlidersHorizontal />{copy.filters}{filterCount > 0 && <span className="gl-filter-count">{filterCount}</span>}
        </button>
      } />
      <Popover.Portal>
        <Popover.Positioner className="popover-positioner" sideOffset={8} align="end">
          <Popover.Popup className="gl-fpanel" aria-label={copy.filters}>
            {compact && <>
              {localSearch}
              <div className="gl-line" role="group" aria-label={t('domains')}>{domainChips}</div>
              {techniqueFilters}
              {!!domains.length && <button className="gl-link gl-propose" type="button"
                onClick={() => { setFacetOpen(false); setProposing(true) }}><Plus />{copy.propose}</button>}
            </>}
            <div className="gl-fgrp">
              <span>{copy.origin}</span>
              <div className="gl-fchips">
                {([
                  ['', copy.allOrigins, facetsQuery.data?.origins.all],
                  ['SEED', copy.seedOrigin, facetsQuery.data?.origins.SEED],
                  ['TEAM', copy.teamOrigin, facetsQuery.data?.origins.TEAM],
                ] as const).map(([value, label, count]) => (
                  <FilterChip key={value || 'ALL'}
                    selected={facets.origin === value}
                    onClick={() => setFacets(f => ({ ...f, origin: value }))}>
                    {label}
                    {count !== undefined && <span className="gl-fchip-cnt">{count}</span>}
                  </FilterChip>
                ))}
              </div>
            </div>
            <div className="gl-fgrp">
              <span>{copy.uses}</span>
              <div className="gl-fchips">
                {copy.usePresets.map(({ slug, zh, en }) => (
                  <FilterChip key={slug}
                    selected={facets.uses.includes(slug)}
                    onClick={() => setFacets(f => ({ ...f, uses: toggleArray(f.uses, slug) }))}>
                    {locale === 'en' ? en : zh}
                  </FilterChip>
                ))}
                <input className="input gl-finput" value={facets.customUse} placeholder={copy.tagsHint} maxLength={128}
                  aria-label={copy.uses} onChange={e => setFacets(f => ({ ...f, customUse: e.target.value }))} />
              </div>
            </div>
            <div className="gl-fgrp">
              <span>{copy.styles}</span>
              <div className="gl-fchips">
                {copy.stylePresets.map(({ slug, zh, en }) => (
                  <FilterChip key={slug}
                    selected={facets.styles.includes(slug)}
                    onClick={() => setFacets(f => ({ ...f, styles: toggleArray(f.styles, slug) }))}>
                    {locale === 'en' ? en : zh}
                  </FilterChip>
                ))}
                <input className="input gl-finput" value={facets.customStyle} placeholder={copy.tagsHint} maxLength={128}
                  aria-label={copy.styles} onChange={e => setFacets(f => ({ ...f, customStyle: e.target.value }))} />
              </div>
            </div>
            <div className="gl-fgrp">
              <span>{copy.license}</span>
              <div className="gl-fchips">
                {LicenseTypeSchema.options.map(value => (
                  <FilterChip key={value}
                    selected={facets.licenseType === value}
                    onClick={() => setFacets(f => ({ ...f, licenseType: f.licenseType === value ? '' : value }))}>
                    {t(licenses[value])}
                  </FilterChip>
                ))}
              </div>
            </div>
            <div className="gl-ffoot">
              <span className="gl-fcount">{first?.totalCount != null ? `${first.totalCount} ${copy.results}` : ''}</span>
              <button type="button" className="btn ghost sm" onClick={() => compact
                ? change({ query: '', selectedDomains: [], selected: undefined, excluded: [], facets: blankFacets })
                : setFacets(blankFacets)}>{copy.reset}</button>
              <button type="button" className="btn sm" onClick={() => setFacetOpen(false)}>{copy.done}</button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
  const sortSelect = (
    <Select size="sm" aria-label={copy.sort} className="gl-sort" value={sort}
      onChange={event => change({ sort: sorts.find(key => key === event.target.value) ?? 'featured' })}>
      {sorts.map(key =>
        <option value={key} key={key}>{copy[key]}</option>)}
    </Select>
  )
  const resultCount = (
    <span role="status">{first?.totalCount != null ? `${first.totalCount} ${copy.results}` : null}</span>
  )

  return (
    <div className="page gl-library">
      {proposing && <ProposeTagDialog domains={proposableDomains} domainId={primaryDomainId} onClose={() => setProposing(false)} />}
      <header className="gl-filters gl-sticky-bar">
        <div className="gl-line gl-r1">
          <GalleryControls compact={compact} {...view} media={media} setMedia={next => {
            change({ media: next })
          }} />
          {compact ? filterMenu : localSearch}
        </div>
        {compact && <div className="gl-line gl-mobile-results">
          {resultCount}
          {sortSelect}
          <GalleryViewToggle {...view} />
        </div>}
        {!compact && <div className="gl-line gl-domains" role="group" aria-label={t('domains')}>
          {domainChips}
          <div className="gl-line gl-bar-right">{filterMenu}{sortSelect}</div>
        </div>}

        {!compact && activeFacetCount > 0 && (
          <div className="gl-line gl-r2">
            {facets.origin && (
              <button type="button" className="gl-pill sm is-active"
                onClick={() => setFacets(f => ({ ...f, origin: '' }))}>
                {copy.origin}: {facets.origin === 'SEED' ? copy.seedOrigin : copy.teamOrigin} <X />
              </button>
            )}
            {facets.uses.map(tag => (
              <button type="button" key={'u-' + tag} className="gl-pill sm is-active"
                onClick={() => setFacets(f => ({ ...f, uses: f.uses.filter(x => x !== tag) }))}>
                {copy.uses}: {formatFacetTag(tag, locale)} <X />
              </button>
            ))}
            {facets.styles.map(tag => (
              <button type="button" key={'s-' + tag} className="gl-pill sm is-active"
                onClick={() => setFacets(f => ({ ...f, styles: f.styles.filter(x => x !== tag) }))}>
                {copy.styles}: {formatFacetTag(tag, locale)} <X />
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
        <NewAssets refresh={() => void search.refetch()} />
      </header>
      {!compact && techniqueFilters}

      {active && (
        <div className="gl-knowledge-wrap">
          <InlineSmartTagBar key={active.id} technique={active} techniques={techniques} domains={proposableDomains}
            onSelectTechnique={choose} onSelectAsset={actions.onSelectAsset} onToggleBasket={actions.onToggleBasket}
            onToggleTechniqueBasket={onToggleTechniqueBasket} />
        </div>
      )}

      {!compact && <div className="gl-line gl-results-bar">
        {resultCount}
        {!effectiveDomains.length && !active && !!proposableDomains.length && <ProposeTag domains={proposableDomains} />}
        {(query || media || effectiveDomains.length > 0 || selected || excluded.length > 0 || activeFacetCount > 0 || sort !== 'featured') && (
          <button type="button" className="gl-link" onClick={reset}>{copy.reset}</button>
        )}
      </div>}

      {search.isError && !search.isFetchNextPageError ? (
        <p role="alert">{t('request_failed')} <button type="button" className="gl-link"
          onClick={() => void search.refetch()}>{t('retry')}</button></p>
      ) : first && !items.length && !search.hasNextPage ? (
        <section className="empty-state">
          <h2>{copy.noMatches}</h2>
          <p>{copy.tryAgain}</p>
          <div className="gl-line">
            {media && effectiveDomains.length > 0 && (
              <button type="button" className="btn secondary" onClick={() => change({ media: undefined })}>
                {copy.showAllMedia}
              </button>
            )}
            <button type="button" className="btn secondary" onClick={reset}>{copy.browse}</button>
            {onCapture && <button type="button" className="btn primary" onClick={onCapture}><Plus />{t('capture')}</button>}
          </div>
        </section>
      ) : (
        <VirtualGallery key={criteria} items={items} pure={view.pure} media={media} actions={actions}
          loading={loading} onLookahead={canPrefetch(search) ? loadNext : undefined} />
      )}
      {search.isFetchNextPageError && !loading && (
        <div className="gl-feed-error" role="alert">
          {copy.moreFailed}
          <button type="button" className="btn secondary sm" onClick={loadNext}>{t('retry')}</button>
        </div>
      )}
      <div className="gl-feed-status" role="status" aria-live="polite">
        {loading ? copy.loading : !search.hasNextPage && !search.isError && items.length > 0
          ? <span className="gl-feed-end">{copy.allShown(items.length)}</span> : null}
      </div>
      <BackToTop />
    </div>
  )
}
