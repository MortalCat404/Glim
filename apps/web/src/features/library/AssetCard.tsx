import { Bookmark, ShoppingBasket, Zap } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import { thumbHashToDataURL } from 'thumbhash'
import { MotionSandbox } from '../../components/sandbox/index.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { mediaLabels } from '../../layouts/navigation.js'
import { usePlaybackSlot } from '../../lib/playback/usePlaybackSlot.js'
import type { GalleryAsset } from '../search/api.js'
import { useCopy } from '../search/copy.js'
import { galleryShortcut } from './GalleryControls.js'
import './gallery.css'

export type { GalleryAsset } from '../search/api.js'
export interface GalleryActions {
  onSelectAsset?: (assetId: string) => void
  onQuickCopy?: (assetId: string, asset: GalleryAsset) => void
  onToggleBasket?: (assetId: string, asset: GalleryAsset) => void
  onToggleFavorite?: (assetId: string, asset: GalleryAsset) => void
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
  const motion = asset.mediaType === 'UI_MOTION' && (asset.motionKind === 'CODE' || asset.motionKind === 'IDEA')
  const video = !motion && asset.processState === 'READY' && asset.mediaType !== 'IMAGE'
  const thumb = media('thumb_480')
  function scrub(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    if (width) setFrame(filmstripFrame((event.clientX - left) / width))
  }
  return (
    <div className="gl-canvas" style={{
      aspectRatio: ratio ?? (asset.width && asset.height ? `${asset.width} / ${asset.height}` : '4 / 3'),
      backgroundColor: asset.dominantColors[0], backgroundImage: hash && `url("${hash}")`,
    }} {...(video || motion ? slot.bind : {})}
      onPointerMove={video ? scrub : undefined}>
      {motion ? (
        slot.active && asset.motionKind ? <MotionSandbox className="gl-motion" mode="immediate"
          motionKind={asset.motionKind} motionCode={asset.motionCode} motionParams={asset.motionParams}
          motionIdea={asset.motionIdea} sandboxOrigin={import.meta.env.VITE_SANDBOX_ORIGIN ?? null} /> :
          <button type="button" className="gl-motion-start" onClick={slot.activateExplicit}>
            <span>{asset.motionIdea?.trigger || asset.title || t('ui_motion')}</span>
            <strong>{asset.motionIdea?.change || asset.motionParams?.easing || copy.preview}</strong>
            <small>{asset.motionIdea?.endState || asset.code}</small>
          </button>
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

export function AssetActions({ asset, onQuickCopy, onToggleBasket, onToggleFavorite, basketIds, favoriteIds }:
  GalleryActions & { asset: GalleryAsset }) {
  const { copy } = useCopy()
  return <div className="gl-actions">
    {onQuickCopy && <button type="button" title={copy.copy} aria-label={copy.copy} onClick={() => onQuickCopy(asset.id, asset)}><Zap /></button>}
    {onToggleFavorite && <button type="button" title={copy.save + ' (S)'} aria-label={copy.save} aria-keyshortcuts="S"
      aria-pressed={favoriteIds?.has(asset.id)} onClick={() => onToggleFavorite(asset.id, asset)}><Bookmark /></button>}
    {onToggleBasket && <button type="button" title={copy.basket + ' (B)'} aria-label={copy.basket} aria-keyshortcuts="B"
      aria-pressed={basketIds?.has(asset.id)} onClick={() => onToggleBasket(asset.id, asset)}><ShoppingBasket /></button>}
  </div>
}

export interface AssetCardProps extends GalleryActions { asset: GalleryAsset; pure?: boolean; ratio?: string }
export function AssetCard({ asset, pure = false, ratio, ...actions }: AssetCardProps) {
  const { copy, t } = useCopy()
  const [hover, setHover] = useState(false)
  const card = useRef<HTMLElement>(null)
  const { onToggleFavorite, onToggleBasket, onSelectAsset } = actions
  useEffect(() => {
    if (!hover) return
    function shortcut(event: KeyboardEvent) {
      const editable = event.target instanceof HTMLElement && (event.target.isContentEditable
        || event.target.matches('input,textarea,select,[role="textbox"]'))
      if (event.target !== document.body && !card.current?.contains(event.target as Node)) return
      const key = galleryShortcut(event, editable)
      const action = key === 's' ? onToggleFavorite : key === 'b' ? onToggleBasket : null
      if (action) { event.preventDefault(); action(asset.id, asset) }
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  }, [hover, asset, onToggleBasket, onToggleFavorite])
  return (
    <article ref={card} className="gl-card" data-pure={pure}
      onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
      onPointerCancel={() => setHover(false)}
      onFocus={() => setHover(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setHover(false) }}>
      <div className="gl-stage" data-interactive={!!onSelectAsset} onClick={event => {
        if (event.target instanceof Element && !event.target.closest('button,.gl-motion')) onSelectAsset?.(asset.id)
      }}>
        <MediaCanvas asset={asset} ratio={ratio} />
        {onSelectAsset && <button type="button" className="gl-open" onClick={() => onSelectAsset(asset.id)}
          aria-label={copy.open + ' · ' + (asset.title || asset.code)}>{copy.open}</button>}
        <AssetActions asset={asset} {...actions} />
      </div>
      {!pure && <div className="gl-caption">
        <strong title={asset.title || asset.code}>{asset.title || asset.code}</strong>
        <span>{t(mediaLabels[asset.mediaType])}</span><LicenseBadge license={asset.licenseType} />
      </div>}
    </article>
  )
}
