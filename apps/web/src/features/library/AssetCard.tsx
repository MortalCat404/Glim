import { queryOptions, useQuery } from '@tanstack/react-query'
import { ShoppingBasket } from 'lucide-react'
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { thumbHashToDataURL } from 'thumbhash'
import { MotionSandbox } from '../../components/sandbox/index.js'
import { GlimBookmarkButton } from '../../components/ui/GlimBookmarkButton.js'
import { GlimCopyIcon } from '../../components/ui/GlimCopyIcon.js'
import { LicenseCornerBadge } from '../../components/ui/LicenseBadge.js'
import { mediaLabels } from '../../layouts/navigation.js'
import { usePlaybackSlot } from '../../lib/playback/usePlaybackSlot.js'
import { isEditing } from '../capture/shortcuts.js'
import { AssetPreview, ExternalReference, isBookmark } from '../detail/AssetPreview.js'
import { loadAssetDetail } from '../detail/reference-api.js'
import { galleryCache, type GalleryAsset } from '../search/api.js'
import { names, useCopy } from '../search/copy.js'
import { techniquesById, useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { galleryShortcut } from './GalleryControls.js'
import { MAX_CARD_ASPECT, MIN_CARD_ASPECT } from './gallery-feed.js'
import posters from './seed-posters.json' with { type: 'json' }
import './gallery.css'

export type { GalleryAsset } from '../search/api.js'
export interface GalleryActions {
  onSelectAsset?: (assetId: string) => void
  onQuickCopy?: (assetId: string, asset: GalleryAsset, anchor?: HTMLElement | null) => void
  onToggleBasket?: (assetId: string, asset: GalleryAsset) => void
  onToggleFavorite?: (assetId: string, asset: GalleryAsset, anchor?: HTMLElement | null) => void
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

export function motionCodeQuery(asset: GalleryAsset) {
  const { id, currentVersion, motionCodeHash, updatedAt } = asset
  return queryOptions({
    ...galleryCache,
    queryKey: ['asset', 'motion-code', id, currentVersion, motionCodeHash ?? updatedAt],
    queryFn: async ({ signal }) => {
      const { asset: detail } = await loadAssetDetail(id, signal)
      // Keep only source, never capabilities, credentials or the entire detail.
      return detail.id === id && detail.currentVersion === currentVersion && detail.motionKind === 'CODE'
        ? detail.motionCode : null
    },
  })
}

function HoverCode({ asset, children }: { asset: GalleryAsset; children: (code: string) => ReactNode }) {
  const query = useQuery(motionCodeQuery(asset))
  return !query.isError && !query.isFetching && query.data?.trim() ? children(query.data) : null
}

function MotionCover({ asset, thumb, eager }: { asset: GalleryAsset; thumb: string; eager: boolean }) {
  const { copy, t } = useCopy()
  const [thumbFailed, setThumbFailed] = useState(false)
  const [posterFailed, setPosterFailed] = useState(false)
  const [inlineDigest, setInlineDigest] = useState<string>()
  useEffect(() => { setThumbFailed(false) }, [thumb])
  const hasThumb = !thumbFailed && asset.processState === 'READY' && !!(asset.thumbHash || asset.sha256)
  const hashes = Object.hasOwn(posters, asset.code) ? posters[asset.code as keyof typeof posters] : undefined
  // Search and Discover supply the digest. Only full inline DTOs (e.g. a
  // collection preview) need a local check, never trust a reused seed code.
  useEffect(() => {
    const source = asset.motionCode
    if (!hashes || hasThumb || !source || asset.motionCodeHash || !globalThis.crypto?.subtle) return
    let live = true
    void crypto.subtle.digest('SHA-256', new TextEncoder().encode(source)).then(bytes => {
      if (live) setInlineDigest(Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join(''))
    }).catch(() => {})
    return () => { live = false }
  }, [asset.motionCode, asset.motionCodeHash, hasThumb, hashes])
  const seed = !posterFailed && hashes?.includes(asset.motionCodeHash ?? inlineDigest ?? '')
  const src = hasThumb ? thumb : seed ? `/seed-posters/${asset.code}.webp` : null
  return src
    ? <img key={src} className="gl-thumb" src={src} alt={asset.title || asset.code}
        loading={eager ? 'eager' : 'lazy'} decoding="async"
        onError={() => hasThumb ? setThumbFailed(true) : setPosterFailed(true)} />
    : <div className="gl-motion-start">
      <small>{asset.code} · {t('ui_motion')}</small>
      <strong>{asset.title || copy.preview}</strong>
      <span>{asset.motionParams?.easing || copy.liveSandbox}</span>
    </div>
}

export const MediaCanvas = memo(function MediaCanvas({ asset, ratio, eager = false }: {
  asset: GalleryAsset; ratio?: string | undefined; eager?: boolean
}) {
  const { copy, t } = useCopy()
  const hash = useMemo(() => decodeThumbHash(asset.thumbHash), [asset.thumbHash])
  const media = (variant: string) => `/media/${encodeURIComponent(asset.id)}/${variant}/${asset.currentVersion}`
  const strip = useRef<HTMLImageElement>(null)
  const [frame, setFrame] = useState(0)
  const [broken, setBroken] = useState('')
  const release = () => strip.current?.removeAttribute('src')
  const isIdea = asset.mediaType === 'UI_MOTION' && asset.motionKind === 'IDEA' && !!asset.motionIdea
  const isCodeMotion = asset.mediaType === 'UI_MOTION' && asset.motionKind === 'CODE'
  const motion = isCodeMotion || (asset.mediaType === 'UI_MOTION' && asset.motionKind === 'IDEA')
  const unresolved = asset.mediaType !== 'UI_MOTION' && asset.processState === 'READY'
    && !asset.thumbHash && !asset.width && !asset.sha256 && !asset.sourceDomain && asset.sourceUrl === undefined
  const video = !unresolved && !isBookmark(asset) && !motion && asset.processState === 'READY' && asset.mediaType !== 'IMAGE'
  const slot = usePlaybackSlot(useId() + asset.id + asset.currentVersion, {
    onPlay() {}, onPause: release, onRelease: release,
  }, video)
  const thumb = media('thumb_480')
  useEffect(() => { setBroken('') }, [thumb])
  function scrub(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    if (width) setFrame(filmstripFrame((event.clientX - left) / width))
  }
  const naturalRatio = (() => {
    if (!asset.width || !asset.height || asset.width <= 0 || asset.height <= 0) {
      return asset.mediaType === 'VIDEO' ? '16 / 9' : '4 / 3'
    }
    const aspect = asset.height / asset.width
    if (aspect < MIN_CARD_ASPECT) return `${Math.round(1000 / MIN_CARD_ASPECT)} / 1000`
    if (aspect > MAX_CARD_ASPECT) return `1000 / ${Math.round(1000 * MAX_CARD_ASPECT)}`
    return `${asset.width} / ${asset.height}`
  })()
  return (
    <div className="gl-canvas" data-fit={ratio ? undefined : 'natural'} style={{
      aspectRatio: ratio ?? naturalRatio,
      backgroundColor: asset.dominantColors[0], backgroundImage: hash && `url("${hash}")`,
    }} {...(video ? slot.bind : {})}
      onPointerMove={video ? event => { slot.bind.onPointerMove(event); scrub(event) } : undefined}>
      {unresolved ? (
        <AssetPreview id={asset.id} key={asset.id}>{resolved =>
          <MediaCanvas asset={resolved} ratio={ratio ?? '4 / 3'} eager={eager} />}</AssetPreview>
      ) : isBookmark(asset) ? <ExternalReference asset={asset} /> : isIdea && asset.motionIdea ? (
        asset.thumbHash && broken !== thumb ? (
          <>
            <img className="gl-thumb" src={thumb} srcSet={`${thumb} 480w, ${media('thumb_640')} 640w`}
              sizes={eager ? '60vw' : '(max-width: 660px) 90vw, 320px'} loading={eager ? 'eager' : 'lazy'}
              decoding="async" alt={asset.title || asset.code} onError={() => setBroken(thumb)} />
            <span className="gl-idea-pill">{copy.concept}</span>
          </>
        ) : (
          <div className="gl-idea-card">
            <span className="gl-idea-badge">{copy.concept}</span>
            <p className="gl-idea-step"><b>{copy.trigger}</b>{asset.motionIdea.trigger}</p>
            <p className="gl-idea-step"><b>{copy.change}</b>{asset.motionIdea.change}</p>
            <p className="gl-idea-step"><b>{copy.endState}</b>{asset.motionIdea.endState}</p>
          </div>
        )
      ) : isCodeMotion ? (
        <MotionSandbox className="gl-motion" mode="hover" compact
          compactStageWidth={asset.origin === 'SEED' ? 480 : 760}
          key={asset.id + ':' + asset.currentVersion + ':' + (asset.motionCodeHash ?? asset.updatedAt)}
          preview={<MotionCover asset={asset} thumb={thumb} eager={eager} />}
          renderWithCode={frame => <HoverCode asset={asset}>{frame}</HoverCode>}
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
})

export function AssetActions({
  asset, onQuickCopy, onToggleBasket, onToggleFavorite, basketIds, favoriteIds,
}: GalleryActions & { asset: GalleryAsset }) {
  const { copy } = useCopy()
  const saved = favoriteIds?.has(asset.id)
  const inBasket = basketIds?.has(asset.id)
  return (
    <div className="gl-actions">
      {onQuickCopy && (
        <button type="button" className="gl-ov glim-cp-btn" title={copy.copy + ' (C)'}
          aria-label={copy.copy} aria-keyshortcuts="C"
          onClick={event => onQuickCopy(asset.id, asset, event.currentTarget)}>
          <GlimCopyIcon />
        </button>
      )}
      {onToggleBasket && (
        <button type="button" className={inBasket ? 'gl-ov saved' : 'gl-ov'} title={copy.basket + ' (B)'}
          aria-label={copy.basket} aria-keyshortcuts="B" aria-pressed={inBasket}
          onClick={() => onToggleBasket(asset.id, asset)}>
          <ShoppingBasket />
        </button>
      )}
      {onToggleFavorite && (
        <GlimBookmarkButton
          variant="overlay"
          saved={!!saved}
          title={copy.save + ' (S)'}
          aria-label={copy.save}
          aria-keyshortcuts="S"
          onClick={event => onToggleFavorite(asset.id, asset, event.currentTarget)}
        />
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

export interface AssetCardProps extends GalleryActions { asset: GalleryAsset; pure?: boolean; ratio?: string; deferActions?: boolean }
export const AssetCard = memo(function AssetCard({ asset, pure = false, ratio, deferActions = false, ...actions }: AssetCardProps) {
  const { copy, locale, t } = useCopy()
  const taxonomy = useTaxonomySnapshot()
  const unbind = useRef<(() => void) | null>(null)
  const { onSelectAsset } = actions
  // On fine pointers the four action buttons and their SVGs are hidden at rest.
  // Mount them on pointer entry or keyboard focus, keeping touch controls available.
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const showActions = !deferActions || hovered || focused
  function leave() {
    unbind.current?.()
    unbind.current = null
  }
  function enter() {
    leave()
    unbind.current = bindCardShortcuts(asset, actions)
  }
  // Keep handlers current if a basket/save action changes while still hovered.
  useLayoutEffect(() => { if (unbind.current) enter() })
  useLayoutEffect(() => leave, [])

  const techNames = useMemo(() => {
    const ids = asset.techniqueIds
    if (!ids?.length || !taxonomy.data?.techniques.length) return []
    const byId = techniquesById(taxonomy.data.techniques)
    return ids.map(id => byId.get(id)).filter((item): item is NonNullable<typeof item> => !!item)
      .slice(0, 2).map(item => names(item, locale)[0])
  }, [asset.techniqueIds, taxonomy.data, locale])

  const duration = formatDuration(asset.durationMs)
  const isCodeSandbox = asset.mediaType === 'UI_MOTION' && asset.motionKind === 'CODE'
  const statusTag = asset.processState === 'FAILED' ? copy.failed
    : asset.processState !== 'READY' ? copy.pending
    : asset.completeness < 80 ? copy.draft : null
  const bottomBadge = duration || null
  const subtitleParts = [
    ...techNames,
    asset.origin === 'SEED' ? copy.seedOrigin : null,
    isCodeSandbox ? copy.liveSandbox : (!techNames.length ? t(mediaLabels[asset.mediaType]) : null),
    asset.citationCount > 0 ? `${copy.cites} ${asset.citationCount}` : null,
  ].filter(Boolean)
  const pureMeta = [
    bottomBadge ?? (isCodeSandbox ? copy.liveSandbox : null),
    ...techNames,
  ].filter(Boolean).join(' · ') || t(mediaLabels[asset.mediaType])

  return (
    <article className="gl-card" data-pure={pure} data-license={asset.licenseType}
      tabIndex={deferActions ? 0 : undefined} aria-label={deferActions ? asset.title || asset.code : undefined}
      onFocus={() => { if (deferActions) setFocused(true) }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}
      onPointerEnter={() => { enter(); if (deferActions) setHovered(true) }}
      onPointerMove={() => { if (!unbind.current) enter(); if (deferActions && !hovered) setHovered(true) }}
      onPointerLeave={() => { leave(); setHovered(false) }}
      onPointerCancel={() => { leave(); setHovered(false) }}
      onKeyDown={event => {
        if (event.target === event.currentTarget && event.key === 'Enter') onSelectAsset?.(asset.id)
        else cardShortcut(event.nativeEvent, asset, actions)
      }}>
      <div className="gl-stage" data-interactive={!!onSelectAsset} onClick={event => {
        if (event.target instanceof Element && !event.target.closest('button, a')) onSelectAsset?.(asset.id)
      }}>
        <MediaCanvas asset={asset} ratio={ratio} />
        <div className="gl-tl">
          <LicenseCornerBadge license={asset.licenseType} />
          {statusTag && <span className="gl-pending">{statusTag}</span>}
        </div>
        {showActions && <AssetActions asset={asset} {...actions} />}
        {!pure && bottomBadge && (
          <div className="gl-bl">
            <span className="gl-seg-tag">{bottomBadge}</span>
          </div>
        )}
        {pure && showActions && (
          <div className="gl-min-cap">
            <span className="mt">{asset.title || asset.code}</span>
            <span className="ms">{pureMeta}</span>
          </div>
        )}
      </div>
      {!pure && (
        <div className="gl-caption" data-interactive={!!onSelectAsset}
          onClick={onSelectAsset ? () => onSelectAsset(asset.id) : undefined}>
          <strong title={asset.title || asset.code}>{asset.title || asset.code}</strong>
          {asset.isFeatured && <span className="gl-featured">{copy.featuredBadge}</span>}
          <span className="gl-sub-row">{subtitleParts.join(' · ')}</span>
        </div>
      )}
    </article>
  )
})
