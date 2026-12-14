import type { MediaType } from '@glim/contracts'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Plus, Search, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { mediaLabels } from '../../layouts/navigation.js'
import { DomainArtwork } from '../../routes/DomainArtwork.js'
import { AssetActions, AssetCard, MediaCanvas, type GalleryActions } from '../library/AssetCard.js'
import { GalleryControls, usePureGallery } from '../library/GalleryControls.js'
import { discoveryApi, type DiscoverFeed } from '../search/api.js'
import { names, useCopy } from '../search/copy.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import './discover.css'

export interface DiscoverPageProps extends GalleryActions {
  onSelectTechnique: (id: string) => void
  onSearch: (query: string) => void
  onCapture?: () => void
}

function TechniqueRail({ techniques, onSelect }: {
  techniques: DiscoverFeed['highFrequencyTechniques']; onSelect: (id: string) => void
}) {
  const { locale, copy } = useCopy()
  const taxonomy = useTaxonomySnapshot()
  const drag = useRef<{ x: number; left: number } | null>(null)
  const moved = useRef(false)
  return <section>
    <h2>{copy.frequent}</h2>
    <div className="gl-rail" onPointerDown={event => {
      moved.current = false
      if (event.button === 0 && event.pointerType === 'mouse') {
        drag.current = { x: event.clientX, left: event.currentTarget.scrollLeft }
      }
    }} onPointerMove={event => {
      if (!drag.current || !event.buttons) return
      const delta = event.clientX - drag.current.x
      if (!moved.current && Math.abs(delta) < 5) return
      moved.current = true
      event.currentTarget.setPointerCapture(event.pointerId)
      event.currentTarget.scrollLeft = drag.current.left - delta
    }} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
      onClickCapture={event => { if (moved.current && event.detail) event.stopPropagation() }}>
      {techniques.map(item => {
        const domain = taxonomy.data?.domains.find(row => row.id === item.domainId)
        return <button key={item.id} onClick={() => onSelect(item.id)}>
          {domain && <DomainArtwork domain={domain.slug} />}
          <span>{names(item, locale)[0]}<small>{names(item, locale)[1]}</small></span>
          <strong>{item.frequency}</strong>
        </button>
      })}
    </div>
  </section>
}

export function DiscoverPage({ onSelectTechnique, onSearch, onCapture, ...actions }: DiscoverPageProps) {
  const { t, locale, copy } = useCopy()
  const [media, setMedia] = useState<MediaType>()
  const view = usePureGallery()
  const taxonomy = useTaxonomySnapshot()
  const feed = useQuery({
    queryKey: ['discover'],
    queryFn: ({ signal }) => discoveryApi<DiscoverFeed>('/discover', signal),
    retry: false, gcTime: 0,
  })
  const data = feed.data
  const filtered = useQuery({
    queryKey: ['discover', 'curated', media], enabled: !!media,
    queryFn: async ({ signal }) => (await discoveryApi<DiscoverFeed>(`/discover?mediaType=${media}`, signal)).curatedAssets,
    retry: false, gcTime: 0,
  })
  const picks = media ? filtered.data : data?.curatedAssets
  const hero = data?.heroAsset
  const chips = taxonomy.data?.techniques.filter(item => hero?.techniqueIds?.includes(item.id)) ?? []
  const date = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  return (
    <div className="page discover gl-discover">
      <h1>{t('discover')}</h1>
      {feed.isError ? <p role="alert">{t('request_failed')} <button className="gl-link"
        onClick={() => void feed.refetch()}>{t('retry')}</button></p>
        : !data ? <p role="status">{copy.loading}</p>
        : data.coldStart || !hero ? <section className="empty-state">
          <div className="empty-symbol"><Sparkles /></div>
          <h2>{t('discover_title')}</h2><p>{t('discover_copy')}</p>
          {onCapture && <button className="btn primary" onClick={onCapture}><Plus />{t('capture')}</button>}
        </section> : <>
          <section className="gl-hero">
            <MediaCanvas asset={hero} ratio="16 / 10" eager />
            <div className="gl-story">
              <div className="gl-line"><span>{copy.spotlight}</span><small>{hero.code}</small><LicenseBadge license={hero.licenseType} /></div>
              <h2>{hero.title || hero.code}</h2>
              {hero.whySaved && <p>{hero.whySaved}</p>}
              {!!chips.length && <div className="gl-line">{chips.map(item => <button key={item.id}
                className="gl-pill" onClick={() => onSelectTechnique(item.id)}>{names(item, locale)[0]}</button>)}</div>}
              <div className="gl-line">
                {actions.onSelectAsset && <button className="btn primary" onClick={() => actions.onSelectAsset?.(hero.id)}>
                  {copy.open}<ArrowUpRight />
                </button>}
                <AssetActions asset={hero} {...actions} />
              </div>
            </div>
          </section>
          <section>
            <div className="gl-line gl-picks"><h2>{copy.picks}</h2>
              <GalleryControls {...view} media={media} setMedia={setMedia} />
            </div>
            {media && filtered.isError ? <button className="gl-link" onClick={() => void filtered.refetch()}>{t('retry')}</button>
              : !picks ? <p role="status">{copy.loading}</p> : picks.length ? <div className="gl-curated">
              {picks.map(asset => <AssetCard key={asset.id} asset={asset} ratio="4 / 3" pure={view.pure} {...actions} />)}
            </div> : <button className="gl-link" onClick={() => media ? setMedia(undefined) : onSearch('')}>{copy.browse}</button>}
          </section>
          {!!data.highFrequencyTechniques.length &&
            <TechniqueRail techniques={data.highFrequencyTechniques} onSelect={onSelectTechnique} />}
          <section className="gl-recent">
            <div>
              <h2>{copy.activity}</h2>
              {data.recentActivity.map(item => <button key={item.id} disabled={!actions.onSelectAsset}
                onClick={() => actions.onSelectAsset?.(item.id)}>
                <small>{t(mediaLabels[item.mediaType])}</small>
                <span>{item.title || item.code}</span>
                <time dateTime={item.updatedAt}>{date.format(new Date(item.updatedAt))}</time>
              </button>)}
            </div>
            <div>
              <h2>{copy.explore}</h2>
              <div className="gl-line">{copy.inspiration.map(text =>
                <button key={text} className="gl-pill" onClick={() => onSearch(text)}><Search />{text}</button>)}</div>
            </div>
          </section>
        </>}
    </div>
  )
}
