import { Popover } from '@base-ui/react/popover'
import {
  DOMAIN_MEDIA_APPLICABILITY, DomainSlugSchema, LicenseTypeSchema,
  type DomainSlug, type LicenseType, type Locale, type MediaType, type TechniqueDto,
} from '@glim/contracts'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { Minus, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FilterChip } from '../../components/ui/Badge.js'
import { Select } from '../../components/ui/Select.js'
import { compactQuery, useMediaQuery } from '../../lib/useMediaQuery.js'
import { domainList, sorts, validateFilters, type Filters } from '../../layouts/navigation.js'
import { discoveryApi, useDebouncedTerm, type GalleryAsset, type SearchPage } from '../search/api.js'
import { formatFacetTag, names, parseFacetTags, stylePresets, useCopy, usePresets } from '../search/copy.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { AssetCard, type GalleryActions } from './AssetCard.js'
import { GalleryControls, GalleryViewToggle, usePureGallery } from './GalleryControls.js'
import { InlineSmartTagBar, ProposeTag, ProposeTagDialog } from './InlineSmartTagBar.js'
import '../search/search.css'

export function applicableDomains(media?: MediaType): readonly DomainSlug[] {
  return media ? DOMAIN_MEDIA_APPLICABILITY[media] : DomainSlugSchema.options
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

function fromSearch(filters: Filters, locale: Locale) {
  const display = (slug: string) => formatFacetTag(slug, locale)
  const uses = filters.useTags ?? []
  const styles = filters.styleTags ?? []
  const isUse = (value: string) => usePresets.some(tag => tag.slug === value)
  const isStyle = (value: string) => stylePresets.some(tag => tag.slug === value)
  return {
    media: filters.media, selected: filters.technique, excluded: filters.exclude ?? [],
    selectedDomains: domainList(filters.domain).filter(slug => applicableDomains(filters.media).includes(slug)),
    sort: filters.sort ?? 'featured', query: filters.q ?? '',
    facets: {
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
    media, domain: selectedDomains, technique: selected, exclude: excluded, q: query,
    sort: sort === 'featured' ? undefined : sort, licenseType: facets.licenseType,
    useTags: [...facets.uses, ...parseFacetTags(facets.customUse)], styleTags: [...facets.styles, ...parseFacetTags(facets.customStyle)],
  })
}

function toggleArray(list: string[], value: string) {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

export function LibraryPage({
  filters, onFiltersChange, initialMedia, initialDomain, initialTechniqueId, initialQuery = '',
  onCapture, onToggleTechniqueBasket, ...actions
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
  useEffect(() => {
    if (selected) window.scrollTo?.({ top: 0 })
  }, [selected])
  const [facetOpen, setFacetOpen] = useState(false)
  const snapshot = useTaxonomySnapshot()
  const domains = snapshot.data?.domains ?? []
  const techniques = snapshot.data?.techniques ?? []
  const active = techniques.find(item => item.id === selected)
  const activeDomainSlug = active ? domains.find(item => item.id === active.domainId)?.slug : undefined
  useEffect(() => {
    if (!activeDomainSlug || route.pick) return
    const compatible = applicableDomains(media).includes(activeDomainSlug)
    if (compatible && selectedDomains.length === 1 && selectedDomains[0] === activeDomainSlug) return
    change({ selectedDomains: [activeDomainSlug], media: compatible ? media : undefined })
  }, [activeDomainSlug, media, selectedDomains, route.pick])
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
  const activeFacetCount = allUses.length + allStyles.length + (facets.licenseType ? 1 : 0)

  const filterCount = activeFacetCount + (compact
    ? effectiveDomains.length + excluded.length + Number(!!selected) + Number(!!query.trim()) : 0)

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
    change(fromSearch({}, locale))
  }
  function choose(id: string) {
    const item = techniques.find(row => row.id === id)
    const next = domains.find(row => row.id === item?.domainId)?.slug
    change({
      media: next && !applicableDomains(media).includes(next) ? undefined : media,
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
      {applicableDomains(media).map(value => {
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
        {!compact && !active && !!domains.length && <ProposeTag domains={domains} domainId={primaryDomainId} />}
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
              <span className="gl-fcount">{first ? `${first.totalCount} ${copy.results}` : ''}</span>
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
    <span role="status">{first ? `${first.totalCount} ${copy.results}` : search.isPending ? copy.loading : null}</span>
  )

  return (
    <div className="page gl-library">
      {proposing && <ProposeTagDialog domains={domains} domainId={primaryDomainId} onClose={() => setProposing(false)} />}
      <header className="gl-filters gl-sticky-bar">
        <div className="gl-line gl-r1">
          <GalleryControls compact={compact} {...view} media={media} setMedia={next => {
            const allowed = applicableDomains(next)
            change({ media: next, selectedDomains: effectiveDomains.filter(slug => allowed.includes(slug)),
              selected: activeDomainSlug && !allowed.includes(activeDomainSlug) ? undefined : selected, excluded: [] })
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
      </header>
      {!compact && techniqueFilters}

      {active && (
        <div className="gl-knowledge-wrap">
          <InlineSmartTagBar key={active.id} technique={active} techniques={techniques} domains={domains}
            onSelectTechnique={choose} onSelectAsset={actions.onSelectAsset} onToggleBasket={actions.onToggleBasket}
            onToggleTechniqueBasket={onToggleTechniqueBasket} />
        </div>
      )}

      {!compact && <div className="gl-line gl-results-bar">
        {resultCount}
        {!effectiveDomains.length && !active && !!domains.length && <ProposeTag domains={domains} />}
        {(query || media || effectiveDomains.length > 0 || selected || excluded.length > 0 || activeFacetCount > 0 || sort !== 'featured') && (
          <button type="button" className="gl-link" onClick={reset}>{copy.reset}</button>
        )}
      </div>}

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
