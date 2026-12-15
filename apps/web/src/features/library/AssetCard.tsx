import { Bookmark, Maximize2, ShoppingBasket, Zap } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import { thumbHashToDataURL } from 'thumbhash'
import { MotionSandbox } from '../../components/sandbox/index.js'
import { LicenseCornerBadge } from '../../components/ui/LicenseBadge.js'
import { mediaLabels } from '../../layouts/navigation.js'
import { usePlaybackSlot } from '../../lib/playback/usePlaybackSlot.js'
import { isEditing } from '../capture/shortcuts.js'
import { AssetPreview, ExternalReference, isBookmark } from '../detail/AssetPreview.js'
import type { GalleryAsset } from '../search/api.js'
import { names, useCopy } from '../search/copy.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { galleryShortcut } from './GalleryControls.js'
import './gallery.css'

export type { GalleryAsset } from '../search/api.js'
export interface GalleryActions {
  onSelectAsset?: (assetId: string) => void
  onQuickCopy?: (assetId: string, asset: GalleryAsset) => void
  onToggleBasket?: (assetId: string, asset: GalleryAsset) => void
  onToggleFavorite?: (assetId: string, asset: GalleryAsset) => void
  onOpenSavePopover?: (assetId: string, anchor: HTMLElement | null) => void
  basketIds?: ReadonlySet<string>
  favoriteIds?: ReadonlySet<string>
}

export function decodeThumbHash(value: string | null) {
  if (!value || value.length > 128) return
  try {
    const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0))
    if (bytes.length >= 5 && (bytes[3]! & 7)) return thumbHashToDataURL(bytes)
  } catch { /* A corrupt placeholder must not suppress the authenticated thumbnail. */ }
}

export function filmstripFrame(fraction: number) {
  return Math.min(19, Math.max(0, Math.floor(fraction * 20)))
}

function formatDuration(ms: number | null) {
  if (!ms || ms <= 0) return ''
  const secs = Math.round(ms / 1000)
  const mins = Math.floor(secs / 60)
  const rem = secs % 60
  return `${mins}:${String(rem).padStart(2, '0')}`
}

export function MediaCanvas({ asset, ratio, eager = false }: {
  asset: GalleryAsset; ratio?: string | undefined; eager?: boolean
}) {
  const { copy, t } = useCopy()
  const hash = useMemo(() => decodeThumbHash(asset.thumbHash), [asset.thumbHash])
  const media = (variant: string) => `/media/${encodeURIComponent(asset.id)}/${variant}/${asset.currentVersion}`
  const strip = useRef<HTMLImageElement>(null)
  const [frame, setFrame] = useState(0)
  const [broken, setBroken] = useState('')
  const release = () => strip.current?.removeAttribute('src')
  const slot = usePlaybackSlot(useId() + asset.id + asset.currentVersion, {
    onPlay() {}, onPause: release, onRelease: release,
  })
  const isIdea = asset.mediaType === 'UI_MOTION' && asset.motionKind === 'IDEA' && !!asset.motionIdea
  const isCodeMotion = asset.mediaType === 'UI_MOTION' && asset.motionKind === 'CODE' && !!asset.motionCode?.trim()
  const motion = isIdea || isCodeMotion || (asset.mediaType === 'UI_MOTION' && asset.motionKind === 'IDEA')
  const unresolved = asset.mediaType !== 'UI_MOTION' && asset.processState === 'READY'
    && !asset.thumbHash && !asset.width && !asset.sha256 && !asset.sourceDomain && asset.sourceUrl === undefined
  const video = !unresolved && !isBookmark(asset) && !motion && asset.processState === 'READY' && asset.mediaType !== 'IMAGE'
  const thumb = media('thumb_480')
  function scrub(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    if (width) setFrame(filmstripFrame((event.clientX - left) / width))
  }
  return (
    <div className="gl-canvas" style={{
      aspectRatio: ratio ?? (asset.width && asset.height ? `${asset.width} / ${asset.height}` : '4 / 3'),
      backgroundColor: asset.dominantColors[0], backgroundImage: hash && `url("${hash}")`,
    }} {...(video ? slot.bind : {})}
      onPointerMove={video ? scrub : undefined}>
      {unresolved ? (
        <AssetPreview id={asset.id} key={asset.id}>{resolved =>
          <MediaCanvas asset={resolved} ratio={ratio ?? '4 / 3'} eager={eager} />}</AssetPreview>
      ) : isBookmark(asset) ? <ExternalReference asset={asset} /> : isIdea && asset.motionIdea ? (
        <div className="gl-idea-card">
          <span className="gl-idea-badge">{copy.concept}</span>
          <div className="gl-idea-cols">
            <div><b>{copy.trigger}</b><span>{asset.motionIdea.trigger}</span></div>
            <span className="gl-idea-arr" aria-hidden="true">→</span>
            <div><b>{copy.change}</b><span>{asset.motionIdea.change}</span></div>
            <span className="gl-idea-arr" aria-hidden="true">→</span>
            <div><b>{copy.endState}</b><span>{asset.motionIdea.endState}</span></div>
          </div>
        </div>
      ) : isCodeMotion ? (
        <MotionSandbox className="gl-motion" mode="viewport" compact
          motionKind="CODE" motionCode={asset.motionCode} motionParams={asset.motionParams}
          motionIdea={asset.motionIdea} sandboxOrigin={import.meta.env.VITE_SANDBOX_ORIGIN ?? null} />
      ) : motion ? (
        <div className="gl-motion-start">
          <span>{asset.title || t('ui_motion')}</span>
          <strong>{asset.motionParams?.easing || copy.preview}</strong>
          <small>{asset.code}</small>
        </div>
      ) : asset.processState === 'READY' && broken !== thumb ? (
        <img className="gl-thumb" src={thumb} srcSet={`${thumb} 480w, ${media('thumb_640')} 640w`}
          sizes={eager ? '60vw' : '(max-width: 660px) 90vw, 320px'} loading={eager ? 'eager' : 'lazy'}
          decoding="async" alt={asset.title || asset.code} onError={() => setBroken(thumb)} />
      ) : <span className="gl-status">{asset.processState === 'FAILED' || broken === thumb ? copy.failed : copy.pending}</span>}
      {video && slot.active && <div className="gl-film">
        <img ref={strip} src={media('filmstrip')} alt="" draggable={false}
          style={{ transform: `translate3d(-${frame % 5 * 20}%, -${Math.floor(frame / 5) * 25}%, 0)` }}
          onError={slot.stop} />
      </div>}
    </div>
  )
}

export function AssetActions({
  asset, onSelectAsset, onQuickCopy, onToggleBasket, onToggleFavorite, onOpenSavePopover, basketIds, favoriteIds,
}: GalleryActions & { asset: GalleryAsset }) {
  const { copy } = useCopy()
  const saved = favoriteIds?.has(asset.id)
  const inBasket = basketIds?.has(asset.id)
  return (
    <div className="gl-actions">
      {onSelectAsset && (
        <button type="button" className="gl-ov" title={copy.open}
          aria-label={copy.open} onClick={() => onSelectAsset(asset.id)}>
          <Maximize2 />
        </button>
      )}
      {(onToggleFavorite || onOpenSavePopover) && (
        <button type="button" className={saved ? 'gl-ov saved' : 'gl-ov'} title={copy.save + ' (S)'}
          aria-label={copy.save} aria-keyshortcuts="S" aria-pressed={saved}
          onClick={event => {
            if (saved && onOpenSavePopover) onOpenSavePopover(asset.id, event.currentTarget)
            else onToggleFavorite?.(asset.id, asset)
          }}>
          <Bookmark fill={saved ? 'currentColor' : 'none'} />
        </button>
      )}
      {onQuickCopy && (
        <button type="button" className="gl-ov bolt" title={copy.copy + ' (C)'}
          aria-label={copy.copy} aria-keyshortcuts="C" onClick={() => onQuickCopy(asset.id, asset)}>
          <Zap />
        </button>
      )}
      {onToggleBasket && (
        <button type="button" className={inBasket ? 'gl-ov saved' : 'gl-ov'} title={copy.basket + ' (B)'}
          aria-label={copy.basket} aria-keyshortcuts="B" aria-pressed={inBasket}
          onClick={() => onToggleBasket(asset.id, asset)}>
          <ShoppingBasket />
        </button>
      )}
    </div>
  )
}

function cardShortcut(event: KeyboardEvent, asset: GalleryAsset, actions: GalleryActions) {
  const key = galleryShortcut(event, isEditing(event.target) || isEditing(document.activeElement))
  const action = key === 's' ? actions.onToggleFavorite : key === 'b' ? actions.onToggleBasket
    : key === 'c' ? actions.onQuickCopy : undefined
  if (!action || document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')) return
  event.preventDefault()
  event.stopPropagation()
  action(asset.id, asset)
}

export function bindCardShortcuts(asset: GalleryAsset, actions: GalleryActions) {
  const shortcut = (event: KeyboardEvent) => cardShortcut(event, asset, actions)
  window.addEventListener('keydown', shortcut, true)
  return () => window.removeEventListener('keydown', shortcut, true)
}

export interface AssetCardProps extends GalleryActions { asset: GalleryAsset; pure?: boolean; ratio?: string }
export function AssetCard({ asset, pure = false, ratio, ...actions }: AssetCardProps) {
  const { copy, locale, t } = useCopy()
  const taxonomy = useTaxonomySnapshot()
  const [hover, setHover] = useState(false)
  const { onToggleFavorite, onToggleBasket, onQuickCopy, onSelectAsset } = actions
  useEffect(() => {
    if (hover) return bindCardShortcuts(asset, actions)
  }, [hover, asset, onToggleBasket, onToggleFavorite, onQuickCopy])

  const techNames = useMemo(() => {
    const ids = asset.techniqueIds
    if (!ids?.length || !taxonomy.data?.techniques.length) return []
    const byId = new Map(taxonomy.data.techniques.map(item => [item.id, item]))
    return ids.map(id => byId.get(id)).filter((item): item is NonNullable<typeof item> => !!item)
      .slice(0, 2).map(item => names(item, locale)[0])
  }, [asset.techniqueIds, taxonomy.data, locale])

  const duration = formatDuration(asset.durationMs)
  const statusTag = asset.processState === 'FAILED' ? copy.failed
    : asset.processState !== 'READY' ? copy.pending
    : asset.completeness < 80 ? copy.draft : null
  const bottomBadge = asset.mediaType === 'UI_MOTION' && asset.motionKind === 'CODE'
    ? copy.liveSandbox
    : duration || null
  const subtitleParts = [
    ...techNames,
    !techNames.length ? t(mediaLabels[asset.mediaType]) : null,
    asset.citationCount > 0 ? `${copy.cites} ${asset.citationCount}` : null,
  ].filter(Boolean)

  return (
    <article className="gl-card" data-pure={pure} data-license={asset.licenseType}
      onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
      onPointerCancel={() => setHover(false)}
      onKeyDown={event => cardShortcut(event.nativeEvent, asset, actions)}>
      <div className="gl-stage" data-interactive={!!onSelectAsset} onClick={event => {
        if (event.target instanceof Element && !event.target.closest('button, a')) onSelectAsset?.(asset.id)
      }}>
        <MediaCanvas asset={asset} ratio={ratio} />
        <div className="gl-tl">
          <LicenseCornerBadge license={asset.licenseType} />
          {statusTag && <span className="gl-pending">{statusTag}</span>}
        </div>
        <AssetActions asset={asset} {...actions} />
        {!pure && bottomBadge && (
          <div className="gl-bl">
            <span className="gl-seg-tag">{bottomBadge}</span>
          </div>
        )}
        {pure && (
          <div className="gl-min-cap">
            <span className="mt">{asset.title || asset.code}</span>
            <span className="ms">{[bottomBadge, ...techNames].filter(Boolean).join(' · ') || t(mediaLabels[asset.mediaType])}</span>
          </div>
        )}
      </div>
      {!pure && (
        <div className="gl-caption" data-interactive={!!onSelectAsset}
          onClick={onSelectAsset ? () => onSelectAsset(asset.id) : undefined}>
          <div className="gl-title-row">
            <strong title={asset.title || asset.code}>{asset.title || asset.code}</strong>
            {asset.isFeatured && <span className="gl-featured">{copy.featuredBadge}</span>}
          </div>
          <div className="gl-sub-row">
            <span>{subtitleParts.join(' · ')}</span>
          </div>
        </div>
      )}
    </article>
  )
}
