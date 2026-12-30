import { Popover } from '@base-ui/react/popover'
import type { CollectionDto, DomainSlug, MediaType, UserDto } from '@glim/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import {
  Bot, Box, Check, ChevronDown, Compass, Ellipsis, Folder, Image, Inbox, Layers, LayoutGrid,
  MousePointer2, PanelLeft, Plus, Shield, SlidersHorizontal, Star, Video, X,
} from 'lucide-react'
import { useEffect, useState, type MouseEvent } from 'react'
import { validateSandboxOrigin } from '../components/sandbox/sandbox-config.js'
import { useBrandTransition } from '../components/transition/BrandTransition.js'
import { BrandMark } from '../components/ui/BrandMark.js'
import { Button } from '../components/ui/Button.js'
import { FavCollectionIcon } from '../components/ui/GlimBookmarkButton.js'
import { Tooltip } from '../components/ui/Tooltip.js'
import { referenceApi } from '../features/detail/reference-api.js'
import { ProposeTagDialog } from '../features/library/InlineSmartTagBar.js'
import { buildFacetCriteria, discoveryApi, galleryCache, type SearchFacets } from '../features/search/api.js'
import { populatedDomainSlugs, useTaxonomySnapshot } from '../features/search/useTaxonomySnapshot.js'
import { useLocale, type MessageKey } from '../i18n/locale.js'
import { readPreference, savePreference } from '../lib/preferences.js'
import { DOMAIN_DISPLAY_ORDER, domainList, validateFilters, type Filters } from './navigation.js'
import { AccountMenu, roleMessageKeys } from './Topbar.js'

interface SidebarProps {
  user: UserDto
  mode: 'full' | 'rail' | 'drawer'
  onToggle: () => void
  onNavigate: () => void
  onOpenShortcuts: () => void
}

const mediaChoices: readonly { value: MediaType; label: MessageKey; shortLabel: MessageKey; icon: typeof Video }[] = [
  { value: 'VIDEO', label: 'video', shortLabel: 'video', icon: Video },
  { value: 'IMAGE', label: 'image', shortLabel: 'image', icon: Image },
  { value: 'UI_MOTION', label: 'ui_motion', shortLabel: 'motion_short', icon: MousePointer2 },
]

function readSectionOpen(key: string) {
  return readPreference(key) !== '0'
}

function SandboxStatus({ rail }: { rail: boolean }) {
  const { t } = useLocale()
  const config = validateSandboxOrigin(window.location.origin, import.meta.env.VITE_SANDBOX_ORIGIN)
  const status = t(config.enabled ? 'sandbox_enabled' : 'sandbox_disabled')
  return (
    <Tooltip label={config.enabled ? status : t('sandbox_hint')} side="right">
      <div className="sandbox-status" tabIndex={0} role="status" data-enabled={config.enabled} aria-label={status}>
        <Box />{!rail && <span>{status}</span>}
      </div>
    </Tooltip>
  )
}

export function Sidebar({ mode, user, onToggle, onNavigate, onOpenShortcuts }: SidebarProps) {
  const { t, locale } = useLocale()
  const location = useLocation()
  const navigate = useNavigate()
  const brandTransition = useBrandTransition()
  const filters = validateFilters(location.search)
  const rail = mode === 'rail'
  const toggle = t(rail ? 'expand_sidebar' : 'collapse_sidebar')
  const onLibrary = location.pathname === '/library'

  const [dimsOpen, setDimsOpen] = useState(() => readSectionOpen('glim.sb.dims'))
  const [collsOpen, setCollsOpen] = useState(() => readSectionOpen('glim.sb.colls'))
  const [workOpen, setWorkOpen] = useState(() => readSectionOpen('glim.sb.work'))
  const [proposing, setProposing] = useState(false)
  const [railFilterOpen, setRailFilterOpen] = useState(false)
  const [railWorkOpen, setRailWorkOpen] = useState(false)

  useEffect(() => {
    if (!rail) {
      setRailFilterOpen(false)
      setRailWorkOpen(false)
    }
  }, [rail])

  function toggleSection(which: 'dims' | 'colls' | 'work') {
    if (which === 'dims') {
      const next = !dimsOpen
      setDimsOpen(next)
      savePreference('glim.sb.dims', next ? '1' : '0')
    } else if (which === 'colls') {
      const next = !collsOpen
      setCollsOpen(next)
      savePreference('glim.sb.colls', next ? '1' : '0')
    } else {
      const next = !workOpen
      setWorkOpen(next)
      savePreference('glim.sb.work', next ? '1' : '0')
    }
  }

  function handleAdminLinkClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      setRailWorkOpen(false)
      onNavigate()
      return
    }
    if (location.pathname === '/admin') {
      setRailWorkOpen(false)
      onNavigate()
      return
    }
    event.preventDefault()
    setRailWorkOpen(false)
    onNavigate()
    brandTransition.play({
      variant: 'compact',
      caption: t(user.role === 'ADMIN' ? 'transition_admin' : 'transition_curation'),
      onSwap: () => { void navigate({ to: '/admin', search: {} }) },
    })
  }

  const inboxQuery = useQuery({
    queryKey: ['inbox', 'sidebar-count'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/inbox?limit=50', {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal,
      })
      if (!response.ok) return 0
      const data = await response.json() as { items?: unknown[] }
      return Array.isArray(data.items) ? data.items.length : 0
    },
    staleTime: 30_000,
    retry: false,
  })

  const collectionsQuery = useQuery({
    queryKey: ['collections', 'sidebar'],
    queryFn: ({ signal }) => referenceApi<CollectionDto[]>('collections', 'GET', undefined, signal),
    staleTime: 30_000,
    retry: false,
  })

  const activeFilters: Filters = onLibrary ? filters : {}
  const facetCriteria = buildFacetCriteria(activeFilters)
  const facetsQuery = useQuery({
    queryKey: ['search', 'facets', facetCriteria],
    queryFn: ({ signal }) => discoveryApi<SearchFacets>(
      facetCriteria ? `/search/facets?${facetCriteria}` : '/search/facets',
      signal,
    ),
    ...galleryCache,
  })

  const taxonomy = useTaxonomySnapshot()
  const populatedDomains = populatedDomainSlugs(taxonomy.data)
  const allDomains = taxonomy.data?.domains ?? []
  const proposableDomains = populatedDomains ? allDomains.filter(item => populatedDomains.has(item.slug)) : allDomains
  const visibleDomainSlugs = DOMAIN_DISPLAY_ORDER.filter(slug => !populatedDomains || populatedDomains.has(slug))

  const inboxCount = inboxQuery.data ?? 0
  const allCollections = collectionsQuery.data ?? []
  const favCollection = allCollections.find(row => row.isFavorite && row.ownerId === user.id)
  const sidebarCollections = allCollections.filter(row => !row.isFavorite).slice(0, 3)

  const activeDomains = onLibrary ? domainList(filters.domain) : []
  const activeMedia = onLibrary ? filters.media : undefined
  const activeMediaIndex = activeMedia ? mediaChoices.findIndex(item => item.value === activeMedia) : -1
  const filterCount = onLibrary
    ? (filters.media ? 1 : 0) + (filters.origin ? 1 : 0) + activeDomains.length
      + (filters.technique ? 1 : 0) + (filters.exclude?.length ?? 0)
      + (filters.useTags?.length ?? 0) + (filters.styleTags?.length ?? 0)
      + (filters.licenseType ? 1 : 0) + (filters.q ? 1 : 0)
    : 0
  const dimFilterCount = onLibrary
    ? (filters.media ? 1 : 0) + activeDomains.length + (filters.technique ? 1 : 0)
    : 0

  const facets = facetsQuery.data
  const libraryCountText = facets
    ? (onLibrary && filterCount > 0 ? `${facets.matchedAssets}/${facets.totalAssets}` : String(facets.totalAssets))
    : null

  function toggleMedia(media: MediaType, keepPopover = false) {
    const nextMedia = onLibrary && filters.media === media ? undefined : media
    const nextSearch: Filters = onLibrary
      ? validateFilters({ ...filters, media: nextMedia })
      : { media }
    if (!keepPopover) onNavigate()
    void navigate({ to: '/library', search: nextSearch, resetScroll: false })
  }

  function selectSidebarDomain(slug: DomainSlug, keepPopover = false) {
    // Left sidebar visual domains are single-select; clicking the sole active domain toggles it off.
    // Media & other filters remain strictly orthogonal and are never silently dropped.
    const clearing = onLibrary && activeDomains.length === 1 && activeDomains[0] === slug && !filters.technique
    const nextSearch: Filters = onLibrary
      ? validateFilters({ ...filters, domain: clearing ? undefined : slug, technique: undefined })
      : { domain: slug }
    if (!keepPopover) onNavigate()
    void navigate({ to: '/library', search: nextSearch, resetScroll: false })
  }

  function clearAllFilters(keepPopover = false) {
    if (!keepPopover) onNavigate()
    void navigate({ to: '/library', search: {}, resetScroll: false })
  }

  const primaryDomainId = activeDomains.length === 1
    ? allDomains.find(item => item.slug === activeDomains[0])?.id
    : undefined

  // Collapsed section contextual summaries
  const dimsHasHiddenActive = !dimsOpen && dimFilterCount > 0
  const dimsSummary = onLibrary && activeDomains.length === 1 && !activeMedia && !filters.technique
    ? { kind: 'dom' as const, slug: activeDomains[0]!, text: t(activeDomains[0]!) }
    : dimFilterCount > 0
      ? { kind: 'active' as const, text: locale === 'en' ? `${dimFilterCount} active` : `已选 ${dimFilterCount} 项` }
      : { kind: 'muted' as const, text: String(visibleDomainSlugs.length) }

  const onInbox = location.pathname === '/inbox'
  const onFavorites = location.pathname === '/collections' && filters.view === 'favorites'
  const activeSidebarColl = location.pathname === '/collections' && !filters.view && filters.collectionId
    ? allCollections.find(row => row.id === filters.collectionId)
    : undefined
  const collsHasHiddenActive = !collsOpen && (onInbox || onFavorites || Boolean(activeSidebarColl))
  const collsSummary = onInbox
    ? { kind: 'active' as const, text: t('inbox') }
    : onFavorites
      ? { kind: 'active' as const, text: t('favorites') }
      : activeSidebarColl
        ? { kind: 'active' as const, text: activeSidebarColl.name }
        : inboxCount > 0
          ? { kind: 'inbox' as const, text: String(inboxCount) }
          : null

  const canAdmin = user.role === 'ADMIN' || user.role === 'CURATOR'
  const adminLabel = user.role === 'ADMIN' ? t('admin') : t('taxonomy')
  const activeWorkLabel = location.pathname === '/me' ? t('me')
    : location.pathname === '/agents' ? t('agents')
    : location.pathname === '/admin' ? adminLabel
    : null
  const workHasHiddenActive = !workOpen && Boolean(activeWorkLabel)

  function renderFilterControls(inPopover = false) {
    return <>
      <div className="sb-media-strip" role="group" aria-label={t('filter_by_media')}
        data-active-index={activeMediaIndex}>
        <span className="sb-media-thumb" aria-hidden="true"
          style={activeMediaIndex >= 0
            ? { opacity: 1, transform: `translate3d(${activeMediaIndex * 100}%, 0, 0)` }
            : { opacity: 0, transform: 'translate3d(0, 0, 0)' }} />
        {mediaChoices.map(({ value, label, shortLabel, icon: Icon }) => {
          const pressed = activeMedia === value
          return (
            <button key={value} type="button" className={pressed ? 'sb-mseg on' : 'sb-mseg'}
              data-media={value} aria-pressed={pressed} title={t(label)}
              onClick={() => toggleMedia(value, inPopover)}>
              <Icon aria-hidden />
              <span>{t(shortLabel)}</span>
            </button>
          )
        })}
      </div>
      <div className="sb-dims-list">
        {visibleDomainSlugs.map(slug => {
          const selected = activeDomains.includes(slug)
          const count = facets ? (facets.domains[slug] ?? 0) : null
          const isZero = count === 0
          return (
            <button key={slug} type="button"
              className={`sb-dim-row${selected ? ' on' : ''}${isZero ? ' is-zero' : ''}`}
              data-domain={slug} aria-pressed={selected}
              onClick={() => selectSidebarDomain(slug, inPopover)}>
              <span className="dim-slot" aria-hidden="true"><span className="domain-dot" /></span>
              <span className="nav-lb">{t(slug)}</span>
              {selected && <span className="dim-chk" aria-hidden="true"><Check /></span>}
              {count !== null && <span className="nav-cnt">{count}</span>}
            </button>
          )
        })}
      </div>
    </>
  }

  return (
    <aside className="sidebar" data-mode={mode}>
      {proposing && proposableDomains.length > 0 && (
        <ProposeTagDialog domains={proposableDomains} domainId={primaryDomainId}
          onClose={() => setProposing(false)} />
      )}
      <div className="sidebar-head">
        <Link to="/discover" onClick={onNavigate}><BrandMark iconOnly={rail} /></Link>
        <Tooltip side="right" label={<>{toggle} <kbd>[</kbd></>}>
          <Button size="icon" variant="ghost" onClick={onToggle} aria-label={toggle} aria-keyshortcuts="[">
            {mode === 'drawer' ? <X /> : <PanelLeft />}
          </Button>
        </Tooltip>
      </div>

      {rail ? (
        <nav aria-label={t('navigation')} className="sidebar-nav rail-nav">
          <div className="nav-group">
            <Tooltip side="right" label={t('discover')}>
              <Link to="/discover" search={{}} activeOptions={{ exact: true }}
                aria-current={location.pathname === '/discover' ? 'page' : undefined}
                className="nav-link" aria-label={t('discover')} onClick={onNavigate}>
                <Compass />
              </Link>
            </Tooltip>
            <Tooltip side="right" label={libraryCountText ? `${t('library')} (${libraryCountText})` : t('library')}>
              <Link to="/library" search={{}} activeOptions={{ exact: true }}
                aria-current={onLibrary ? 'page' : undefined}
                className="nav-link" aria-label={t('library')} onClick={onNavigate}>
                <LayoutGrid />
              </Link>
            </Tooltip>
            <Popover.Root open={railFilterOpen} onOpenChange={setRailFilterOpen}>
              <Tooltip side="right" label={filterCount > 0 ? `${t('filter_library')} (${filterCount})` : t('filter_library')}>
                <Popover.Trigger render={
                  <button type="button" className={onLibrary && filterCount > 0 ? 'nav-link filter-on' : 'nav-link'}
                    aria-label={t('filter_library')} aria-expanded={railFilterOpen}>
                    <SlidersHorizontal />
                    {onLibrary && filterCount > 0 && <span className="rail-badge is-filter">{filterCount}</span>}
                  </button>
                } />
              </Tooltip>
              <Popover.Portal>
                <Popover.Positioner className="popover-positioner" side="right" sideOffset={10} align="start">
                  <Popover.Popup className="rail-pop rp-filter" aria-label={t('filter_library')}>
                    <div className="rp-head">
                      <span>{t('filter_library')}</span>
                      {onLibrary && filterCount > 0 && (
                        <button type="button" className="rp-reset" onClick={() => clearAllFilters(true)}>
                          {locale === 'en' ? 'Reset' : '清空'}
                        </button>
                      )}
                    </div>
                    {renderFilterControls(true)}
                    {proposableDomains.length > 0 && (
                      <div className="sb-filter-foot">
                        <button type="button" className="sb-dim-dict"
                          onClick={() => { setRailFilterOpen(false); setProposing(true) }}>
                          <Plus /><span className="nav-lb">{t('propose_technique')}</span>
                        </button>
                      </div>
                    )}
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          </div>

          <div className="rail-sep" aria-hidden="true" />

          <div className="nav-group">
            <Tooltip side="right" label={inboxCount > 0 ? `${t('inbox')} (${inboxCount})` : t('inbox')}>
              <Link to="/inbox" search={{}} activeOptions={{ exact: true }}
                aria-current={onInbox ? 'page' : undefined}
                className="nav-link" aria-label={t('inbox')} onClick={onNavigate}>
                <Inbox />
                {inboxCount > 0 && <span className="rail-badge">{inboxCount}</span>}
              </Link>
            </Tooltip>
            <Tooltip side="right" label={(favCollection?.itemCount ?? 0) > 0 ? `${t('favorites')} (${favCollection!.itemCount})` : t('favorites')}>
              <Link to="/collections" search={{ view: 'favorites' }} activeOptions={{ exact: true }}
                aria-current={onFavorites ? 'page' : undefined}
                className="nav-link" aria-label={t('favorites')} data-glim-fav-link="true" onClick={onNavigate}>
                <FavCollectionIcon hasSaved={(favCollection?.itemCount ?? 0) > 0} />
              </Link>
            </Tooltip>
            <Tooltip side="right" label={t('collections')}>
              <Link to="/collections" search={{}} activeOptions={{ exact: true }}
                aria-current={location.pathname === '/collections' && !filters.view ? 'page' : undefined}
                className="nav-link" aria-label={t('collections')} onClick={onNavigate}>
                <Folder />
              </Link>
            </Tooltip>
          </div>

          <div className="rail-sep" aria-hidden="true" />

          <div className="nav-group">
            <Popover.Root open={railWorkOpen} onOpenChange={setRailWorkOpen}>
              <Tooltip side="right" label={t('workspace')}>
                <Popover.Trigger render={
                  <button type="button" className={activeWorkLabel ? 'nav-link is-active' : 'nav-link'}
                    aria-label={t('workspace')} aria-expanded={railWorkOpen}>
                    <Layers />
                  </button>
                } />
              </Tooltip>
              <Popover.Portal>
                <Popover.Positioner className="popover-positioner" side="right" sideOffset={10} align="end">
                  <Popover.Popup className="rail-pop rp-work" aria-label={t('workspace')}>
                    <div className="rp-head"><span>{t('workspace')}</span></div>
                    <div className="rp-list">
                      <Link to="/me" search={{}} activeOptions={{ exact: true }} className="nav-link"
                        aria-current={location.pathname === '/me' ? 'page' : undefined}
                        onClick={() => { setRailWorkOpen(false); onNavigate() }}>
                        <Star /><span className="nav-lb">{t('me')}</span>
                      </Link>
                      <Link to="/agents" search={{}} activeOptions={{ exact: true }} className="nav-link"
                        aria-current={location.pathname === '/agents' ? 'page' : undefined}
                        onClick={() => { setRailWorkOpen(false); onNavigate() }}>
                        <Bot /><span className="nav-lb">{t('agents')}</span>
                      </Link>
                      {canAdmin && (
                        <Link to="/admin" search={{}} activeOptions={{ exact: true }} className="nav-link"
                          aria-current={location.pathname === '/admin' ? 'page' : undefined}
                          onClick={handleAdminLinkClick}>
                          <Shield /><span className="nav-lb">{adminLabel}</span>
                        </Link>
                      )}
                    </div>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          </div>
        </nav>
      ) : (
        <nav aria-label={t('navigation')} className="sidebar-nav">
          <div className="nav-group">
            <Link to="/discover" search={{}} activeOptions={{ exact: true }}
              aria-current={location.pathname === '/discover' ? 'page' : undefined}
              className="nav-link is-primary" aria-label={t('discover')} onClick={onNavigate}>
              <Compass /><span className="nav-lb">{t('discover')}</span>
            </Link>
            <Link to="/library" search={{}} activeOptions={{ exact: true }}
              aria-current={onLibrary ? 'page' : undefined}
              className="nav-link is-primary" aria-label={t('library')} onClick={onNavigate}>
              <LayoutGrid /><span className="nav-lb">{t('library')}</span>
              {libraryCountText !== null && <span className="nav-cnt">{libraryCountText}</span>}
            </Link>
          </div>

          <div className={`sb-sec-group${dimsOpen ? ' open' : ''}${dimsHasHiddenActive ? ' has-hidden-active' : ''}`}
            id="sb-grp-dims">
            <div className="sb-sec-head">
              <button type="button" className="sb-sec-toggle" aria-expanded={dimsOpen}
                aria-controls="sb-panel-dims" onClick={() => toggleSection('dims')}>
                <span className="sb-sec-tlabel">{t('filter_library')}</span>
                <span className={`sb-sec-summary${dimsSummary.kind === 'dom' ? ' is-dom' : dimsSummary.kind === 'muted' ? ' is-muted' : ''}`}
                  data-domain={dimsSummary.kind === 'dom' ? dimsSummary.slug : undefined}>
                  {dimsSummary.kind === 'dom' && <i aria-hidden="true" />}
                  {dimsSummary.text}
                </span>
              </button>
              {proposableDomains.length > 0 && (
                <Tooltip side="top" label={t('propose_technique')}>
                  <button type="button" className="sb-sec-act" aria-label={t('propose_technique')}
                    onClick={() => setProposing(true)}>
                    <Plus />
                  </button>
                </Tooltip>
              )}
              <button type="button" className="sb-sec-chev-btn" tabIndex={-1} aria-hidden="true"
                onClick={() => toggleSection('dims')}>
                <span className="sb-sec-chev"><ChevronDown /></span>
              </button>
            </div>
            <div className="sb-sec-panel" id="sb-panel-dims" inert={!dimsOpen}>
              <div className="sb-sec-inner">
                {renderFilterControls(false)}
              </div>
            </div>
          </div>

          <div className={`sb-sec-group${collsOpen ? ' open' : ''}${collsHasHiddenActive ? ' has-hidden-active' : ''}`}
            id="sb-grp-colls">
            <div className="sb-sec-head">
              <button type="button" className="sb-sec-toggle" aria-expanded={collsOpen}
                aria-controls="sb-panel-colls" onClick={() => toggleSection('colls')}>
                <span className="sb-sec-tlabel">{t('personal')}</span>
                {collsSummary && (
                  <span className={`sb-sec-summary${collsSummary.kind === 'inbox' ? ' is-inbox' : ''}`}>
                    {collsSummary.text}
                  </span>
                )}
              </button>
              <Link to="/collections" search={{}} activeOptions={{ exact: true }}
                className="sb-sec-all" onClick={onNavigate}
                aria-current={location.pathname === '/collections' && !filters.view && !filters.collectionId ? 'page' : undefined}>
                {allCollections.length > 0 ? `${t('all')} ${allCollections.length}` : t('all')}
              </Link>
              <button type="button" className="sb-sec-chev-btn" tabIndex={-1} aria-hidden="true"
                onClick={() => toggleSection('colls')}>
                <span className="sb-sec-chev"><ChevronDown /></span>
              </button>
            </div>
            <div className="sb-sec-panel" id="sb-panel-colls" inert={!collsOpen}>
              <div className="sb-sec-inner">
                <Link to="/inbox" search={{}} activeOptions={{ exact: true }}
                  aria-current={onInbox ? 'page' : undefined}
                  className="nav-link" aria-label={t('inbox')} onClick={onNavigate}>
                  <Inbox /><span className="nav-lb">{t('inbox')}</span>
                  {inboxCount > 0 && <span className="nav-pill-cnt">{inboxCount}</span>}
                </Link>
                <Link to="/collections" search={{ view: 'favorites' }} activeOptions={{ exact: true }}
                  aria-current={onFavorites ? 'page' : undefined}
                  className="nav-link" aria-label={t('favorites')} data-glim-fav-link="true" onClick={onNavigate}>
                  <FavCollectionIcon hasSaved={(favCollection?.itemCount ?? 0) > 0} />
                  <span className="nav-lb">{t('favorites')}</span>
                  {(favCollection?.itemCount ?? 0) > 0 && (
                    <span className="nav-cnt" data-glim-fav-count="true">{favCollection!.itemCount}</span>
                  )}
                </Link>
                {sidebarCollections.map(collection => (
                  <Link key={collection.id} to="/collections" search={{ collectionId: collection.id }}
                    activeOptions={{ exact: true }} className="nav-link" onClick={onNavigate}
                    aria-current={location.pathname === '/collections' && !filters.view && filters.collectionId === collection.id ? 'page' : undefined}>
                    <Folder />
                    <span className="nav-lb">{collection.name}</span>
                    {collection.itemCount > 0 && <span className="nav-cnt">{collection.itemCount}</span>}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className={`sb-sec-group${workOpen ? ' open' : ''}${workHasHiddenActive ? ' has-hidden-active' : ''}`}
            id="sb-grp-work">
            <div className="sb-sec-head">
              <button type="button" className="sb-sec-toggle" aria-expanded={workOpen}
                aria-controls="sb-panel-work" onClick={() => toggleSection('work')}>
                <span className="sb-sec-tlabel">{t('workspace')}</span>
                {activeWorkLabel && <span className="sb-sec-summary">{activeWorkLabel}</span>}
              </button>
              <button type="button" className="sb-sec-chev-btn" tabIndex={-1} aria-hidden="true"
                onClick={() => toggleSection('work')}>
                <span className="sb-sec-chev"><ChevronDown /></span>
              </button>
            </div>
            <div className="sb-sec-panel" id="sb-panel-work" inert={!workOpen}>
              <div className="sb-sec-inner">
                <Link to="/me" search={{}} activeOptions={{ exact: true }}
                  aria-current={location.pathname === '/me' ? 'page' : undefined}
                  className="nav-link" aria-label={t('me')} onClick={onNavigate}>
                  <Star /><span className="nav-lb">{t('me')}</span>
                </Link>
                <Link to="/agents" search={{}} activeOptions={{ exact: true }}
                  aria-current={location.pathname === '/agents' ? 'page' : undefined}
                  className="nav-link" aria-label={t('agents')} onClick={onNavigate}>
                  <Bot /><span className="nav-lb">{t('agents')}</span>
                </Link>
                {canAdmin && (
                  <Link to="/admin" search={{}} activeOptions={{ exact: true }}
                    aria-current={location.pathname === '/admin' ? 'page' : undefined}
                    className="nav-link" aria-label={adminLabel} onClick={handleAdminLinkClick}>
                    <Shield /><span className="nav-lb">{adminLabel}</span>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </nav>
      )}

      <div className="sidebar-foot">
        <SandboxStatus rail={rail} />
        <AccountMenu user={user} onOpenShortcuts={onOpenShortcuts} side="top" align="start" trigger={
          <button type="button" className="sb-user" aria-label={t('account')}>
            <span className="sb-avatar" aria-hidden="true">{Array.from(user.name)[0]?.toUpperCase()}</span>
            {!rail && <>
              <span className="sb-user-meta">
                <span className="sb-user-name">{user.name}</span>
                <span className="sb-user-role">{t(roleMessageKeys[user.role])}</span>
              </span>
              <Ellipsis />
            </>}
          </button>
        } />
      </div>
    </aside>
  )
}
