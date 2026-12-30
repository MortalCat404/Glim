import type { MediaType } from '@glim/contracts'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight, ChevronLeft, ChevronRight, Layers, Plus, Search, ShoppingBasket, Sparkles,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { GlimBookmarkButton } from '../../components/ui/GlimBookmarkButton.js'
import { GlimCopyIcon } from '../../components/ui/GlimCopyIcon.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { mediaLabels } from '../../layouts/navigation.js'
import { DomainArtwork } from '../../routes/DomainArtwork.js'
import type { DetailNavItem } from '../detail/AssetDetailDrawer.js'
import { AssetCard, MediaCanvas, type GalleryActions } from '../library/AssetCard.js'
import { GalleryControls, usePureGallery } from '../library/GalleryControls.js'
import { discoveryApi, galleryCache, type DiscoverFeed } from '../search/api.js'
import { formatFacetTag, names, useCopy } from '../search/copy.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import './discover.css'

export interface DiscoverPageProps extends GalleryActions {
  onSelectTechnique: (id: string) => void
  onSearch: (query: string) => void
  onCapture?: () => void
  onOpenSearch?: () => void
  onOpenInbox?: () => void
  onSyncNav?: (items: readonly DetailNavItem[]) => void
}

function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil((((d.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7)
}

function formatDuration(ms: number | null) {
  if (!ms || ms <= 0) return ''
  const secs = Math.round(ms / 1000)
  const mins = Math.floor(secs / 60)
  const rem = secs % 60
  return `${mins}:${String(rem).padStart(2, '0')}`
}

function TechniqueRail({ techniques, onSelect, onBrowse }: {
  techniques: DiscoverFeed['highFrequencyTechniques']
  onSelect: (id: string) => void
  onBrowse: () => void
}) {
  const { locale, t, copy } = useCopy()
  const taxonomy = useTaxonomySnapshot()
  const scroller = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; left: number; vx: number; lastX: number; lastT: number } | null>(null)
  const moved = useRef(false)
  const [edges, setEdges] = useState({ start: true, end: false })

  function syncEdges() {
    const el = scroller.current
    if (!el) return
    const start = el.scrollLeft <= 2
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
    setEdges(prev => (prev.start === start && prev.end === end ? prev : { start, end }))
  }

  useEffect(() => { syncEdges() }, [techniques.length])

  function step(delta: number) {
    scroller.current?.scrollBy({ left: delta, behavior: 'smooth' })
  }

  return (
    <section className="disc-sec">
      <div className="disc-sec-head">
        <div>
          <h2 className="disc-sec-title">{copy.frequent}</h2>
          <p className="disc-sec-sub">{copy.frequentHint}</p>
        </div>
        <div className="disc-shelf-nav">
          <button type="button" className="shelf-arrow" disabled={edges.start}
            aria-label="Previous" onClick={() => step(-480)}><ChevronLeft /></button>
          <button type="button" className="shelf-arrow" disabled={edges.end}
            aria-label="Next" onClick={() => step(480)}><ChevronRight /></button>
          <button type="button" className="gl-link disc-more-link" onClick={onBrowse}>
            {copy.browseDomains} <ChevronRight />
          </button>
        </div>
      </div>
      <div className={`gl-shelf-wrap${edges.start ? ' at-start' : ''}${edges.end ? ' at-end' : ''}`}>
        <div ref={scroller} className="gl-rail" onScroll={syncEdges}
          onPointerDown={event => {
            moved.current = false
            if (event.button === 0 && event.pointerType === 'mouse') {
              drag.current = {
                x: event.clientX, left: event.currentTarget.scrollLeft,
                vx: 0, lastX: event.clientX, lastT: performance.now(),
              }
            }
          }}
          onPointerMove={event => {
            if (!drag.current || !event.buttons) return
            const delta = event.clientX - drag.current.x
            if (!moved.current && Math.abs(delta) < 5) return
            moved.current = true
            event.currentTarget.setPointerCapture(event.pointerId)
            const now = performance.now()
            const dt = Math.max(1, now - drag.current.lastT)
            drag.current.vx = (event.clientX - drag.current.lastX) / dt
            drag.current.lastX = event.clientX
            drag.current.lastT = now
            event.currentTarget.scrollLeft = drag.current.left - delta
          }}
          onPointerUp={event => {
            if (drag.current && moved.current && Math.abs(drag.current.vx) > 0.25) {
              event.currentTarget.scrollBy({ left: -drag.current.vx * 240, behavior: 'smooth' })
            }
            drag.current = null
          }}
          onPointerCancel={() => { drag.current = null }}
          onClickCapture={event => { if (moved.current && event.detail) event.stopPropagation() }}>
          {techniques.map(item => {
            const domain = taxonomy.data?.domains.find(row => row.id === item.domainId)
            const [primary, secondary] = names(item, locale)
            return (
              <button type="button" key={item.id} className="shelf-card" onClick={() => onSelect(item.id)}>
                <div className="shelf-art">
                  {domain && <DomainArtwork domain={domain.slug} />}
                </div>
                <div className="shelf-meta">
                  <strong className="shelf-name">{primary}</strong>
                  <span className="shelf-sub">
                    {domain ? `${t(domain.slug)} · ` : ''}{secondary !== primary ? `${secondary} · ` : ''}
                    {copy.teamExamples} {item.frequency}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}

export function DiscoverPage({
  onSelectTechnique, onSearch, onCapture, onOpenSearch, onOpenInbox, onSyncNav, ...actions
}: DiscoverPageProps) {
  const { t, locale, copy } = useCopy()
  const [media, setMedia] = useState<MediaType>()
  const view = usePureGallery()
  const taxonomy = useTaxonomySnapshot()

  const feed = useQuery({
    queryKey: ['discover'],
    queryFn: ({ signal }) => discoveryApi<DiscoverFeed>('/discover', signal),
    ...galleryCache,
  })
  const inboxQuery = useQuery({
    queryKey: ['inbox', 'sidebar-count'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/inbox?limit=50', {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal,
      })
      if (!response.ok) return 0
      const body = await response.json() as { items?: unknown[] }
      return Array.isArray(body.items) ? body.items.length : 0
    },
    staleTime: 30_000,
    retry: false,
  })

  const data = feed.data
  const filtered = useQuery({
    queryKey: ['discover', 'curated', media], enabled: !!media,
    queryFn: async ({ signal }) => (await discoveryApi<DiscoverFeed>(`/discover?mediaType=${media}`, signal)).curatedAssets,
    ...galleryCache,
  })
  const picks = media ? filtered.data : data?.curatedAssets
  const hero = data?.heroAsset
  const navList = useMemo(() => {
    const map = new Map<string, DetailNavItem>()
    const add = (item?: { id: string; title?: string | null; code: string } | null) => {
      if (item && !map.has(item.id)) map.set(item.id, { id: item.id, title: item.title || item.code })
    }
    add(hero)
    for (const item of picks ?? []) add(item)
    for (const item of data?.recentActivity ?? []) add(item)
    return [...map.values()]
  }, [hero, picks, data?.recentActivity])
  useEffect(() => { onSyncNav?.(navList) }, [navList, onSyncNav])
  const domains = taxonomy.data?.domains ?? []
  const techniques = taxonomy.data?.techniques ?? []
  const chips = techniques.filter(item => hero?.techniqueIds?.includes(item.id))
  const inboxCount = inboxQuery.data ?? 0
  const week = isoWeek()
  const dateFmt = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })

  function formatRelative(iso: string) {
    const dt = new Date(iso)
    const diffDays = Math.floor((Date.now() - dt.getTime()) / 86_400_000)
    if (diffDays <= 0) return copy.today
    if (diffDays === 1) return copy.yesterday
    if (diffDays < 7) return locale === 'en' ? `${diffDays}${copy.daysAgo}` : `${diffDays} ${copy.daysAgo}`
    return dateFmt.format(dt)
  }

  const heroSpecs = hero ? [
    t(mediaLabels[hero.mediaType]),
    hero.durationMs ? formatDuration(hero.durationMs) : null,
    hero.width && hero.height ? `${hero.width}×${hero.height}` : null,
  ].filter(Boolean).join(' · ') : ''
  const heroMoodUse = hero ? [...hero.styleTags, ...hero.useTags].slice(0, 4).map(tag => formatFacetTag(tag, locale)).join(' · ') || copy.specDefault : ''
  const heroSaved = hero ? actions.favoriteIds?.has(hero.id) : false
  const heroInBasket = hero ? actions.basketIds?.has(hero.id) : false

  return (
    <div className="page discover gl-discover">
      <div className="disc-head">
        <h1>
          {locale === 'en' ? `Week ${week} · ${copy.weekCuration}` : `第 ${week} 周 · ${copy.weekCuration}`}
        </h1>
        {onOpenInbox && (
          <button type="button" className="disc-pill" onClick={onOpenInbox}>
            <span className="pdot" data-active={inboxCount > 0} aria-hidden="true" />
            {inboxCount > 0 ? (
              <>
                <span className="pnum">{inboxCount}</span>
                <span className="pmut">{copy.inboxPending}</span>
              </>
            ) : (
              <span className="pmut">{copy.inboxClear}</span>
            )}
            <ChevronRight />
          </button>
        )}
      </div>

      {feed.isError ? (
        <p role="alert">{t('request_failed')} <button type="button" className="gl-link"
          onClick={() => void feed.refetch()}>{t('retry')}</button></p>
      ) : !data ? (
        <p role="status">{copy.loading}</p>
      ) : data.coldStart || !hero ? (
        <section className="empty-state">
          <div className="empty-symbol"><Sparkles /></div>
          <h2>{t('discover_title')}</h2>
          <p>{t('discover_copy')}</p>
          {onCapture && <button type="button" className="btn primary" onClick={onCapture}><Plus />{t('capture')}</button>}
        </section>
      ) : (
        <>
          <section className="gl-hero">
            <div className="gl-hero-media" role={actions.onSelectAsset ? 'button' : undefined}
              tabIndex={actions.onSelectAsset ? 0 : undefined}
              onClick={() => actions.onSelectAsset?.(hero.id)}
              onKeyDown={event => {
                if (actions.onSelectAsset && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  actions.onSelectAsset(hero.id)
                }
              }}>
              <MediaCanvas asset={hero} ratio="16 / 10" eager />
              <div className="disc-hero-top">
                <span className="disc-chip-badge"><i className="sq" aria-hidden="true" />{copy.spotlight}</span>
                {hero.durationMs ? <span className="disc-chip-badge mono">{formatDuration(hero.durationMs)}</span> : null}
              </div>
            </div>
            <div className="gl-story">
              <div className="gl-story-kicker">
                <span>{t(mediaLabels[hero.mediaType])}</span>
                <small>{hero.code}</small>
                {hero.citationCount > 0 && <span>· {copy.cites} {hero.citationCount}</span>}
                <LicenseBadge license={hero.licenseType} />
              </div>
              <h2 className={actions.onSelectAsset ? 'clickable' : undefined}
                onClick={() => actions.onSelectAsset?.(hero.id)}>
                {hero.title || hero.code}
              </h2>
              {hero.whySaved && <p className="gl-story-why">{hero.whySaved}</p>}
              {!!chips.length && (
                <div className="gl-line">
                  {chips.map(item => {
                    const dom = domains.find(row => row.id === item.domainId)
                    return (
                      <button type="button" key={item.id} className="gl-pill tech-chip"
                        onClick={() => onSelectTechnique(item.id)}>
                        {dom && <span className="dom">{t(dom.slug)}</span>}
                        {names(item, locale)[0]}
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="disc-feat-specs">
                <div className="disc-feat-spec"><span>{copy.specMedia}</span><span>{heroSpecs}</span></div>
                <div className="disc-feat-spec"><span>{copy.specMoodUse}</span><span>{heroMoodUse}</span></div>
              </div>
              <div className="disc-feat-foot">
                {actions.onQuickCopy && (
                  <button type="button" className="btn primary glim-cp-btn"
                    data-cp-done={locale === 'en' ? 'Copied' : '已复制'}
                    onClick={event => actions.onQuickCopy?.(hero.id, hero, event.currentTarget)}>
                    <GlimCopyIcon /><span className="cp-lbl">{copy.copy}</span>
                  </button>
                )}
                {actions.onSelectAsset && (
                  <button type="button" className="btn secondary" onClick={() => actions.onSelectAsset?.(hero.id)}>
                    {copy.open}
                  </button>
                )}
                {actions.onToggleBasket && (
                  <button type="button" className={`btn icon${heroInBasket ? ' saved-btn' : ''}`}
                    title={copy.basket} aria-label={copy.basket} aria-pressed={heroInBasket}
                    onClick={() => actions.onToggleBasket?.(hero.id, hero)}>
                    <ShoppingBasket />
                  </button>
                )}
                {actions.onToggleFavorite && (
                  <GlimBookmarkButton
                    variant="icon"
                    saved={!!heroSaved}
                    title={copy.save}
                    aria-label={copy.save}
                    onClick={event => actions.onToggleFavorite?.(hero.id, hero, event.currentTarget)}
                  />
                )}
              </div>
            </div>
          </section>

          <section className="disc-sec">
            <div className="disc-sec-head gl-picks">
              <div className="gl-line">
                <h2 className="disc-sec-title">{copy.picks}</h2>
                {picks && <span className="disc-sec-count">{picks.length}</span>}
              </div>
              <GalleryControls {...view} media={media} setMedia={setMedia} />
              <button type="button" className="gl-link disc-more-link" onClick={() => onSearch('')}>
                {copy.allLibrary} <ChevronRight />
              </button>
            </div>
            {media && filtered.isError ? (
              <button type="button" className="gl-link" onClick={() => void filtered.refetch()}>{t('retry')}</button>
            ) : !picks ? (
              <p role="status">{copy.loading}</p>
            ) : picks.length ? (
              <div className={view.pure ? 'gl-curated is-pure' : 'gl-curated'}>
                {picks.map(asset => <AssetCard key={asset.id} asset={asset} ratio="4 / 3" pure={view.pure} {...actions} />)}
              </div>
            ) : (
              <button type="button" className="gl-link" onClick={() => media ? setMedia(undefined) : onSearch('')}>
                {copy.browse}
              </button>
            )}
          </section>

          {!!data.highFrequencyTechniques.length && (
            <TechniqueRail techniques={data.highFrequencyTechniques}
              onSelect={onSelectTechnique} onBrowse={() => onSearch('')} />
          )}

          <section className="disc-sec gl-recent">
            <div>
              <div className="disc-sec-head">
                <h2 className="disc-sec-title">{copy.activity}</h2>
              </div>
              <div className="disc-group">
                {data.recentActivity.map(item => (
                  <button type="button" key={item.id} className="disc-act-row" disabled={!actions.onSelectAsset}
                    onClick={() => actions.onSelectAsset?.(item.id)}>
                    <span className="disc-act-badge" data-media={item.mediaType}>
                      {t(mediaLabels[item.mediaType]).slice(0, 1)}
                    </span>
                    <span className="disc-act-main">
                      <strong>{item.title || item.code}</strong>
                      <small>{item.code} · {t(mediaLabels[item.mediaType])}</small>
                    </span>
                    <time dateTime={item.updatedAt}>{formatRelative(item.updatedAt)}</time>
                  </button>
                ))}
              </div>
            </div>
            <div className="disc-explore-col">
              <div className="disc-sec-head">
                <h2 className="disc-sec-title">{copy.explore}</h2>
                {onOpenSearch && (
                  <button type="button" className="btn ghost sm" onClick={onOpenSearch}>
                    <Search />{copy.globalSearch} <kbd>⌘K</kbd>
                  </button>
                )}
              </div>
              <div className="gl-line disc-quick-pills">
                {copy.inspiration.map(text => (
                  <button type="button" key={text} className="gl-pill" onClick={() => onSearch(text)}>
                    <Search />{text}
                  </button>
                ))}
              </div>
              <button type="button" className="disc-dict-card" onClick={() => onSearch('')}>
                <span className="disc-dict-ic"><Layers /></span>
                <span className="disc-dict-body">
                  <strong>
                    {copy.dictTitle}
                    {techniques.length > 0 && <small>{techniques.length} {copy.dictUnit}</small>}
                  </strong>
                  <span>{copy.dictDesc}</span>
                </span>
                <ArrowRight className="disc-dict-arrow" />
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
