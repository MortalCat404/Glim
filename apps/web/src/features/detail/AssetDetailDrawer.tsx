import {
  AssetTombstoneDtoSchema, PromptTargetSchema,
  type AnnotationDto, type AssetDto, type AssetTombstoneDto, type CitationDto,
  type CompilePromptRequest, type DomainSlug, type PromptReferenceItemInput, type PromptTarget,
} from '@glim/contracts'
import {
  Archive, Award, Bot, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, FileCode2, ImagePlus, Link, Lock,
  MoreHorizontal, Pause, Play, Plus, ShoppingBasket, Sparkles, Trash2,
} from 'lucide-react'
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type MutableRefObject } from 'react'
import { MotionSandbox, type SandboxCaptureFn } from '../../components/sandbox/index.js'
import { ChoiceChip } from '../../components/ui/Badge.js'
import { Button } from '../../components/ui/Button.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { Menu, MenuItem } from '../../components/ui/Menu.js'
import { SpringSeg } from '../../components/ui/SpringSeg.js'
import { useLocale } from '../../i18n/locale.js'
import { AppShellContext } from '../../layouts/AppShell.js'
import { mediaLabels, PRIMARY_DOMAIN_SLUGS } from '../../layouts/navigation.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { basketStore } from '../basket/basket-store.js'
import { canManageCover, captureApi, COVER_IMAGE_MIMES, validateCoverFile } from '../capture/api.js'
import { isEditing, validLink } from '../capture/shortcuts.js'
import { FavoriteButton } from '../collections/FavoriteButton.js'
import { formatFacetTag } from '../search/copy.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { canPromoteAsDemo, PromoteDemoDialog, ProposeTechniqueDialog } from '../taxonomy/index.js'
import { AssetPreview, ExternalReference, isBookmark } from './AssetPreview.js'
import { AssetTombstoneView } from './AssetTombstoneView.js'
import { useCopyAction } from './ClipboardCopyFallbackDialog.js'
import { QuickCopyButton } from './QuickCopyButton.js'
import { useCopy } from './copy.js'
import { ArchivedError, loadAssetDetail, referenceApi, usePromptPreview, type AssetDetail } from './reference-api.js'
import {
  AVOID_KEYS, ConflictWarnings, normalizeAvoidKey, ReferencePanel, resolveDoNotBorrow, useShortcut,
  type SheetNavControls,
} from './reference-ui.js'

export interface DetailNavItem {
  id: string
  title: string
}

export type AssetDetailDrawerProps = ({ assetId: string } | { asset: Pick<AssetDto, 'id'> }) & {
  userId?: string | undefined
  initialDetail?: AssetDetail
  open?: boolean
  onClose: () => void
  onOpenAsset?: (assetId: string) => void
  onArchived?: (tombstone: AssetTombstoneDto) => void
  onFavoriteChange?: (assetId: string, favorited: boolean) => void
  navItems?: readonly DetailNavItem[] | undefined
  onReachNavEnd?: (() => void) | undefined
}

function fmtClock(ms: number) {
  const total = Math.max(0, Math.round(ms / 100) / 10)
  const mins = Math.floor(total / 60)
  const secs = total - mins * 60
  return mins > 0 ? `${mins}:${secs.toFixed(1).padStart(4, '0')}` : `${secs.toFixed(1)}s`
}

function fmtHudClock(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function toggleList<T>(items: T[], item: T) {
  return items.includes(item) ? items.filter(x => x !== item) : [...items, item]
}

export function AssetDetailDrawer(props: AssetDetailDrawerProps) {
  const id = 'asset' in props ? props.asset.id : props.assetId
  return props.open === false ? null : <MountedDrawer key={id} {...props} initialId={id} />
}

function MountedDrawer({
  initialId, initialDetail, userId, onClose, onOpenAsset, onArchived, onFavoriteChange, navItems, onReachNavEnd,
}: AssetDetailDrawerProps & { initialId: string }) {
  const { t } = useCopy()
  const { t: shellT } = useLocale()
  const shell = useContext(AppShellContext)
  const { copyText, feedback: headFeedback } = useCopyAction()
  const [assetId, setAssetId] = useState(initialId)
  const [stepDir, setStepDir] = useState<-1 | 0 | 1>(0)
  const [localDetail, setDetail] = useState<AssetDetail | AssetTombstoneDto | 'error'>()
  const detail = localDetail ?? (initialDetail?.asset.id === assetId ? initialDetail : undefined)
  const [specOpen, setSpecOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [proposeOpen, setProposeOpen] = useState(false)
  const [promoteOpen, setPromoteOpen] = useState(false)
  const [activeSegRange, setActiveSegRange] = useState<{ startMs: number; endMs: number } | undefined>()
  const [scrolled, setScrolled] = useState(false)
  const userRole = shell?.user.role ?? 'MEMBER'
  const isCurator = userRole === 'CURATOR' || userRole === 'ADMIN'

  useLayoutEffect(() => {
    playbackCoordinator.enterDetailMutex(assetId)
    return () => playbackCoordinator.exitDetailMutex(assetId)
  }, [assetId])

  useEffect(() => {
    setScrolled(false)
    setArchiveOpen(false)
    if (initialDetail?.asset.id === assetId) return
    const controller = new AbortController()
    void loadAssetDetail(assetId, controller.signal)
      .then(data => { if (!controller.signal.aborted) setDetail(data) })
      .catch(error => {
        if (!controller.signal.aborted) setDetail(error instanceof ArchivedError ? error.tombstone : 'error')
      })
    return () => controller.abort()
  }, [assetId, initialDetail])

  const navIndex = navItems && navItems.length > 1 ? navItems.findIndex(row => row.id === assetId) : -1
  const hasNav = navIndex >= 0 && !!navItems && navItems.length > 1
  const prevItem = hasNav && navIndex > 0 ? navItems[navIndex - 1] : undefined
  const nextItem = hasNav && navIndex < navItems.length - 1 ? navItems[navIndex + 1] : undefined

  const stepTo = useCallback((dir: -1 | 1) => {
    const target = dir < 0 ? prevItem : nextItem
    if (!target) return
    if (dir > 0 && navItems && navIndex >= navItems.length - 4) onReachNavEnd?.()
    setStepDir(dir)
    setDetail(undefined)
    setAssetId(target.id)
  }, [prevItem, nextItem, navItems, navIndex, onReachNavEnd])

  useEffect(() => {
    if (!hasNav || specOpen || archiveOpen || proposeOpen || promoteOpen) return
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      const focus = document.activeElement
      if (focus instanceof HTMLElement && (focus.matches('input,textarea,select,[role=textbox],[role=menuitem]') || focus.isContentEditable)) return
      event.preventDefault()
      stepTo(event.key === 'ArrowRight' ? 1 : -1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hasNav, specOpen, archiveOpen, proposeOpen, promoteOpen, stepTo])

  function archived(tombstone: AssetTombstoneDto) {
    basketStore.remove(tombstone.id)
    setArchiveOpen(false)
    setDetail(tombstone)
    onArchived?.(tombstone)
  }

  const loaded = detail && detail !== 'error' && !('status' in detail) ? detail : undefined
  const spaceLabel = loaded
    ? loaded.asset.spaceType === 'TEAM_PUBLIC' ? t('spacePublic')
      : loaded.asset.spaceType === 'PROJECT_SPACE' ? t('spaceProject') : t('spaceDraft')
    : undefined

  function copyAssetLink() {
    if (!loaded) return
    const origin = typeof location === 'undefined' ? '' : location.origin
    void copyText(`${origin}/assets/${loaded.asset.id}`, t('linkCopied'))
  }

  const prevTitle = prevItem ? `${t('prevLabel')}：${prevItem.title} (←)` : t('firstAsset')
  const nextTitle = nextItem ? `${t('nextLabel')}：${nextItem.title} (→)` : t('lastAsset')

  const sheetNav: SheetNavControls | undefined = hasNav ? {
    hasPrev: !!prevItem,
    hasNext: !!nextItem,
    prevTitle,
    nextTitle,
    onPrev: () => stepTo(-1),
    onNext: () => stepTo(1),
  } : undefined

  const navPill = hasNav ? (
    <>
      <div className="dnav-pill" role="group" aria-label={t('browsePrevNext')}>
        <button
          type="button"
          className="dnav-step"
          disabled={!prevItem}
          title={prevTitle}
          aria-label={t('prevAsset')}
          onClick={() => stepTo(-1)}
        >
          <ChevronLeft />
        </button>
        <button
          type="button"
          className="dnav-step"
          disabled={!nextItem}
          title={nextTitle}
          aria-label={t('nextAsset')}
          onClick={() => stepTo(1)}
        >
          <ChevronRight />
        </button>
      </div>
      <span className="dhead-sep dnav-head-sep" aria-hidden="true" />
    </>
  ) : null

  const headerLeft = loaded ? (
    <>
      <LicenseBadge license={loaded.asset.licenseType} />
      <span className="dhead-meta">
        <span className="mono">#{loaded.asset.code}</span>
        <span>·</span>
        <span>
          {shellT(mediaLabels[loaded.asset.mediaType])}
          {loaded.asset.durationMs ? ` · ${fmtClock(loaded.asset.durationMs)}` : ''}
        </span>
      </span>
      {loaded.asset.spaceType !== 'TEAM_PUBLIC' && spaceLabel && (
        <span className="tag-mini">{spaceLabel}</span>
      )}
    </>
  ) : undefined

  const headerExtra = (navPill || loaded) ? (
    <>
      {navPill}
      {loaded && (
        <>
          <FavoriteButton
            assetId={loaded.asset.id}
            userId={userId}
            unified
            onChange={favorited => onFavoriteChange?.(loaded.asset.id, favorited)}
          />
          <span className="dhead-sep" aria-hidden="true" />
          {loaded.capabilities.canExportPrompt && loaded.markdownSpec != null && (
            <Button size="sm" variant="ghost" onClick={() => setSpecOpen(true)}>
              <FileCode2 /><span>{t('md')}</span>
            </Button>
          )}
          <Menu
            trigger={
              <Button size="icon" variant="ghost" className="dhead-more" aria-label={t('more')} title={t('more')}>
                <MoreHorizontal />
              </Button>
            }
          >
            <MenuItem onClick={copyAssetLink}>
              <Link /><span>{t('copyAssetLink')}</span>
            </MenuItem>
            <MenuItem onClick={() => setProposeOpen(true)}>
              <Plus /><span>{t('proposeFromAsset')}</span>
            </MenuItem>
            {isCurator && canPromoteAsDemo(loaded.asset) && (
              <MenuItem onClick={() => setPromoteOpen(true)}>
                <Award /><span>{t('setAsDemo')}</span>
              </MenuItem>
            )}
            {loaded.capabilities.canArchive && (
              <MenuItem className="menu-item danger" onClick={() => setArchiveOpen(true)}>
                <Archive /><span>{t('archive')}</span>
              </MenuItem>
            )}
          </Menu>
        </>
      )}
    </>
  ) : undefined

  const fallbackTitle = (hasNav && navItems[navIndex]?.title) || t('details')

  return (
    <>
      <ReferencePanel
        variant="sheet"
        scrolled={scrolled}
        title={loaded ? (loaded.asset.title || loaded.asset.code) : fallbackTitle}
        {...(headerLeft && { headerLeft })}
        {...(headerExtra && { headerExtra })}
        {...(sheetNav && { sheetNav })}
        onClose={onClose}
        assetId={assetId}
      >
        {!detail ? (
          <div className="ref-content"><p role="status">{t('loading')}</p></div>
        ) : detail === 'error' ? (
          <div className="ref-content"><p role="alert">{t('unavailable')}</p></div>
        ) : 'status' in detail ? (
          <AssetTombstoneView tombstone={detail} />
        ) : (
          <DetailContent
            key={assetId}
            detail={detail}
            userId={userId}
            spaceLabel={spaceLabel ?? t('spacePublic')}
            confirmOpen={archiveOpen || proposeOpen || promoteOpen}
            stepDir={stepDir}
            onScrollState={setScrolled}
            onActiveRangeChange={setActiveSegRange}
            onAssetUpdated={nextAsset => setDetail(prev => prev && prev !== 'error' && !('status' in prev)
              ? { ...prev, asset: nextAsset } : prev)}
            onDetailReloaded={nextDetail => setDetail(nextDetail)}
            select={onOpenAsset ?? (next => { setStepDir(0); setDetail(undefined); setAssetId(next) })}
          />
        )}
      </ReferencePanel>
      {specOpen && loaded?.capabilities.canExportPrompt && loaded.markdownSpec != null && (
        <MarkdownSpecModal asset={loaded.asset} markdownSpec={loaded.markdownSpec} onClose={() => setSpecOpen(false)} />
      )}
      {archiveOpen && loaded && (
        <ArchiveConfirmation asset={loaded.asset} onClose={() => setArchiveOpen(false)} archived={archived} />
      )}
      {(proposeOpen || promoteOpen) && loaded && (
        <DetailTaxonomyOverlays
          loaded={loaded}
          userRole={userRole}
          proposeOpen={proposeOpen}
          promoteOpen={promoteOpen}
          activeSegRange={activeSegRange}
          onClosePropose={() => setProposeOpen(false)}
          onClosePromote={() => setPromoteOpen(false)}
          onSelectTechnique={id => shell?.onSelectTechnique(id)}
        />
      )}
      {headFeedback}
    </>
  )
}

function DetailTaxonomyOverlays({
  loaded, userRole, proposeOpen, promoteOpen, activeSegRange, onClosePropose, onClosePromote, onSelectTechnique,
}: {
  loaded: AssetDetail
  userRole: 'MEMBER' | 'CURATOR' | 'ADMIN'
  proposeOpen: boolean
  promoteOpen: boolean
  activeSegRange: { startMs: number; endMs: number } | undefined
  onClosePropose: () => void
  onClosePromote: () => void
  onSelectTechnique: (id: string) => void
}) {
  const taxonomy = useTaxonomySnapshot(true)
  return (
    <>
      {proposeOpen && (
        <ProposeTechniqueDialog
          open
          domains={taxonomy.data?.domains ?? []}
          techniques={taxonomy.data?.techniques ?? []}
          role={userRole}
          context={{
            sourceAsset: loaded.asset,
            whySaved: loaded.asset.whySaved,
            segmentRange: activeSegRange,
          }}
          layer="elevated"
          onClose={onClosePropose}
          onUseExisting={tech => onSelectTechnique(tech.id)}
        />
      )}
      {promoteOpen && (
        <PromoteDemoDialog
          open
          asset={loaded.asset}
          techniques={taxonomy.data?.techniques ?? []}
          annotatedTechniqueIds={loaded.annotationsWithTechniques.map(row => row.annotation.techniqueId)}
          onClose={onClosePromote}
        />
      )}
    </>
  )
}

function AssetStage({
  asset, segment, timeRanges, onSelectSegment, sandboxCaptureRef,
}: {
  asset: AssetDto
  segment: AnnotationDto | undefined
  timeRanges: AssetDetail['annotationsWithTechniques']
  onSelectSegment: (row: AssetDetail['annotationsWithTechniques'][number] | undefined) => void
  sandboxCaptureRef?: MutableRefObject<SandboxCaptureFn | null> | undefined
}) {
  const { locale, t } = useCopy()
  const video = useRef<HTMLVideoElement>(null)
  const [imgFallback, setImgFallback] = useState(false)
  const [playheadPct, setPlayheadPct] = useState(0)
  const [currentMs, setCurrentMs] = useState(0)
  const [playing, setPlaying] = useState(false)
  const { reducedMotion, detailOwnerId } = useSyncExternalStore(
    playbackCoordinator.subscribe,
    playbackCoordinator.getSnapshot,
    playbackCoordinator.getSnapshot,
  )
  const paused = detailOwnerId !== asset.id
  const path = (variant: string) => `/media/${encodeURIComponent(asset.id)}/${variant}/${asset.currentVersion}`

  useEffect(() => { setImgFallback(false) }, [asset.id, asset.currentVersion])

  const totalMs = asset.durationMs ?? Math.max(0, ...timeRanges.map(r => r.annotation.endMs ?? 0))

  useEffect(() => {
    const player = video.current
    if (!player) return
    const onTime = () => {
      const durSec = player.duration || (totalMs > 0 ? totalMs / 1000 : 0)
      setCurrentMs(player.currentTime * 1000)
      if (durSec > 0) setPlayheadPct(Math.min(100, Math.max(0, (player.currentTime / durSec) * 100)))
    }
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    player.addEventListener('timeupdate', onTime)
    player.addEventListener('play', onPlay)
    player.addEventListener('pause', onPause)
    player.addEventListener('ended', onPause)
    return () => {
      player.removeEventListener('timeupdate', onTime)
      player.removeEventListener('play', onPlay)
      player.removeEventListener('pause', onPause)
      player.removeEventListener('ended', onPause)
    }
  }, [totalMs])

  useEffect(() => {
    const player = video.current
    if (!player) return
    player.pause()
    if (paused) return
    if (segment?.startMs == null || segment.endMs == null) {
      if (!reducedMotion && !document.hidden) void player.play().catch(() => {})
      return
    }
    const start = segment.startMs / 1000
    const end = segment.endMs / 1000
    function seek() {
      if (!player) return
      player.currentTime = start
      setCurrentMs(segment!.startMs ?? 0)
      if (totalMs > 0) setPlayheadPct(Math.min(100, Math.max(0, ((segment!.startMs ?? 0) / totalMs) * 100)))
      if (!reducedMotion && !document.hidden) void player.play().catch(() => {})
    }
    function loop() {
      if (!player || player.seeking || (player.paused && !player.ended)) return
      if (player.currentTime >= end || player.ended) {
        if (reducedMotion) player.pause()
        else seek()
      }
    }
    if (player.readyState >= 1) seek()
    else player.addEventListener('loadedmetadata', seek, { once: true })
    player.addEventListener('timeupdate', loop)
    player.addEventListener('ended', loop)
    return () => {
      player.removeEventListener('loadedmetadata', seek)
      player.removeEventListener('timeupdate', loop)
      player.removeEventListener('ended', loop)
      player.pause()
    }
  }, [segment, paused, reducedMotion, totalMs])

  function togglePlay() {
    const player = video.current
    if (!player) return
    if (player.paused) void player.play().catch(() => {})
    else player.pause()
  }

  useShortcut(' ', togglePlay, asset.mediaType === 'VIDEO', asset.id)

  if (isBookmark(asset)) {
    return (
      <div className="dstage">
        <div className="dstage-view is-idea">
          <ExternalReference asset={asset} />
        </div>
      </div>
    )
  }

  if (asset.mediaType === 'IMAGE') {
    const ar = asset.width && asset.height ? asset.width / asset.height : 1.33
    const framed = ar < 1.35
    return (
      <div className="dstage">
        <div className={framed ? 'dstage-view is-framed' : 'dstage-view'}>
          <div className="dstage-player">
            <img
              className="ref-media"
              src={imgFallback ? path('thumb_640') : path('original')}
              onError={() => setImgFallback(true)}
              alt={asset.title ?? asset.code}
            />
          </div>
        </div>
      </div>
    )
  }

  if (asset.mediaType === 'UI_MOTION' && asset.motionKind && asset.motionKind !== 'RECORDING') {
    const isIdea = asset.motionKind === 'IDEA'
    return (
      <div className="dstage">
        <div className={isIdea ? 'dstage-view is-idea' : 'dstage-view is-framed'}>
          <div className={isIdea ? 'dstage-player dstage-idea-wrap' : 'dstage-player dstage-sandbox-wrap'}>
            <MotionSandbox
              className="ref-motion"
              mode="immediate"
              controls="detail"
              motionKind={asset.motionKind}
              motionCode={asset.motionCode}
              motionIdea={asset.motionIdea}
              motionParams={asset.motionParams}
              preview={isIdea && asset.thumbHash ? (
                <img
                  className="dstage-idea-cover"
                  src={path('poster')}
                  alt={asset.title ?? asset.code}
                />
              ) : undefined}
              paused={paused}
              reducedMotion={reducedMotion}
              captureRef={!isIdea ? sandboxCaptureRef : undefined}
              sandboxOrigin={import.meta.env.VITE_SANDBOX_ORIGIN ?? null}
            />
          </div>
        </div>
      </div>
    )
  }

  const loopText = segment?.startMs != null && segment.endMs != null
    ? `${t('loop')} ${fmtClock(segment.startMs)}–${fmtClock(segment.endMs)}`
    : t('fullClip')

  return (
    <div className="dstage">
      <div className="dstage-view">
        <div className="dstage-player">
          <video
            ref={video}
            className="ref-media"
            muted
            playsInline
            preload="metadata"
            aria-label={asset.title ?? asset.code}
            poster={path('poster')}
            src={path('original')}
            onClick={togglePlay}
          />
          <div className="dstage-hud">
            <button
              type="button"
              className="dstage-play"
              aria-label={playing ? t('pause') : t('play')}
              title={`${playing ? t('pause') : t('play')} · Space`}
              onClick={togglePlay}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <span className="tm">{fmtHudClock(currentMs)} / {fmtHudClock(totalMs)}</span>
            <span className="dstage-loop">{loopText}</span>
          </div>
        </div>
      </div>
      {totalMs > 0 && (
        <div className="dstage-tl">
          <div className="detail-tl-track" onClick={event => {
            const player = video.current
            if (!player || (event.target as Element).closest('button')) return
            const rect = event.currentTarget.getBoundingClientRect()
            const frac = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
            const dur = player.duration || totalMs / 1000
            onSelectSegment(undefined)
            player.currentTime = frac * dur
            setCurrentMs(frac * dur * 1000)
            setPlayheadPct(frac * 100)
          }}>
            {timeRanges.map(row => {
              const s = row.annotation.startMs ?? 0
              const e = row.annotation.endMs ?? s
              const left = (s / totalMs) * 100
              const width = Math.max(2, ((e - s) / totalMs) * 100)
              const label = locale === 'en' ? row.technique.nameEn : row.technique.nameZh
              const isAi = row.annotation.state === 'AI'
              return (
                <button
                  type="button"
                  key={row.annotation.id}
                  className={isAi ? 'detail-tl-seg ai' : 'detail-tl-seg'}
                  data-active={segment?.id === row.annotation.id}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  title={`${label} (${fmtClock(s)}–${fmtClock(e)})`}
                  aria-label={`${label} ${fmtClock(s)}–${fmtClock(e)}`}
                  onClick={() => onSelectSegment(row)}
                />
              )
            })}
            <span className="detail-tl-ph" style={{ left: `${playheadPct}%` }} aria-hidden="true" />
          </div>
          <div className="detail-tl-ticks">
            <span>0.0s</span>
            <span>{fmtClock(totalMs / 2)}</span>
            <span>{fmtClock(totalMs)}</span>
          </div>
          {timeRanges.length > 0 && (
            <div className="dseg-pills">
              {timeRanges.map(row => {
                const { annotation, technique } = row
                const name = locale === 'en' ? technique.nameEn : technique.nameZh
                const active = segment?.id === annotation.id
                const isAi = annotation.state === 'AI'
                return (
                  <button
                    type="button"
                    key={annotation.id}
                    className={`dseg-pill${active ? ' on' : ''}${isAi ? ' ai' : ''}`}
                    aria-pressed={active}
                    onClick={() => onSelectSegment(row)}
                  >
                    <span className="tm">{fmtClock(annotation.startMs!)}–{fmtClock(annotation.endMs!)}</span>
                    <span>{name}</span>
                    {isAi && <span className="ai-tag">AI</span>}
                  </button>
                )
              })}
              <button
                type="button"
                className={!segment ? 'dseg-pill on' : 'dseg-pill'}
                aria-pressed={!segment}
                onClick={() => onSelectSegment(undefined)}
              >
                {t('fullClip')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

type ShelfTab = 'related' | 'annotations' | 'provenance'

function DetailContent({
  detail, userId, spaceLabel, confirmOpen, stepDir, onScrollState, onActiveRangeChange, onAssetUpdated,
  onDetailReloaded, select,
}: {
  detail: AssetDetail
  userId?: string | undefined
  spaceLabel: string
  confirmOpen: boolean
  stepDir: -1 | 0 | 1
  onScrollState: (scrolled: boolean) => void
  onActiveRangeChange?: (range: { startMs: number; endMs: number } | undefined) => void
  onAssetUpdated?: (asset: AssetDto) => void
  onDetailReloaded?: (detail: AssetDetail) => void
  select: (id: string) => void
}) {
  const { asset, capabilities, annotationsWithTechniques: annotations } = detail
  const { locale, t } = useCopy()
  const { copyText, feedback, notify } = useCopyAction()
  const targetInputId = useId()
  const purposeInputId = useId()
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const coverInputRef = useRef<HTMLInputElement>(null)
  const sandboxCaptureRef = useRef<SandboxCaptureFn | null>(null)
  const [coverBusy, setCoverBusy] = useState(false)
  const [coverPending, setCoverPending] = useState(false)
  const [coverErr, setCoverErr] = useState('')
  const canEditCover = capabilities.canEdit && canManageCover(asset)

  const handleCoverFile = useCallback(async (file: File) => {
    if (!canEditCover || coverBusy) return
    if (validateCoverFile(file)) {
      setCoverErr(t('coverInvalid'))
      return
    }
    setCoverErr('')
    setCoverBusy(true)
    try {
      const updated = await captureApi.uploadAndSetCover(asset.id, file)
      onAssetUpdated?.(updated)
      if (updated.thumbHash) {
        setCoverPending(false)
        notify(t('coverUpdated'))
      } else {
        setCoverPending(true)
      }
    } catch {
      setCoverErr(t('error'))
    } finally {
      setCoverBusy(false)
    }
  }, [asset.id, canEditCover, coverBusy, notify, onAssetUpdated, t])

  const handleCaptureCover = useCallback(async () => {
    if (!canEditCover || coverBusy) return
    setCoverErr('')
    setCoverBusy(true)
    try {
      const captured = await sandboxCaptureRef.current?.()
      if (!captured) {
        setCoverErr(t('captureCoverFailed'))
        return
      }
      const updated = await captureApi.uploadAndSetCover(asset.id, captured)
      onAssetUpdated?.(updated)
      if (updated.thumbHash) {
        setCoverPending(false)
        notify(t('coverUpdated'))
      } else {
        setCoverPending(true)
      }
    } catch {
      setCoverErr(t('error'))
    } finally {
      setCoverBusy(false)
    }
  }, [asset.id, canEditCover, coverBusy, notify, onAssetUpdated, t])

  const handleRemoveCover = useCallback(async () => {
    if (!canEditCover || coverBusy) return
    setCoverErr('')
    setCoverBusy(true)
    try {
      const updated = await captureApi.removeCover(asset.id)
      onAssetUpdated?.(updated)
      setCoverPending(false)
      notify(t('coverRemoved'))
    } catch {
      setCoverErr(t('error'))
    } finally {
      setCoverBusy(false)
    }
  }, [asset.id, canEditCover, coverBusy, notify, onAssetUpdated, t])

  useEffect(() => {
    if (!canEditCover || confirmOpen) return
    function onPaste(event: ClipboardEvent) {
      if (event.defaultPrevented) return
      const imageFile = Array.from(event.clipboardData?.files ?? []).find(f => f.type.startsWith('image/'))
      if (!imageFile) return
      if (isEditing(event.target) && event.clipboardData?.getData('text/plain')) return
      event.preventDefault()
      void handleCoverFile(imageFile)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [canEditCover, confirmOpen, handleCoverFile])

  useEffect(() => {
    if (!coverPending) return
    let live = true
    const controller = new AbortController()
    const delays = [450, 900, 1600, 2600]
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = (attempt: number) => {
      timer = setTimeout(async () => {
        if (!live) return
        try {
          const fresh = await loadAssetDetail(asset.id, controller.signal)
          if (!live) return
          if (fresh.asset.thumbHash) {
            onDetailReloaded?.(fresh)
            setCoverPending(false)
            notify(t('coverUpdated'))
            return
          }
        } catch { /* ignore transient poll failure */ }
        if (attempt + 1 < delays.length) poll(attempt + 1)
        else if (live) setCoverPending(false)
      }, delays[attempt])
    }
    poll(0)
    return () => { live = false; controller.abort(); if (timer) clearTimeout(timer) }
  }, [asset.id, coverPending, notify, onDetailReloaded, t])
  const [citations, setCitations] = useState(detail.citations)
  const [target, setTarget] = useState<PromptTarget>(
    asset.mediaType === 'VIDEO' ? 'VIDEO_GEN'
      : asset.mediaType === 'IMAGE' ? 'IMAGE_GEN' : 'CODE_AGENT',
  )
  const [purpose, setPurpose] = useState(t('defaultPurpose'))
  const [editedPrompt, setEditedPrompt] = useState<string | null>(null)
  const [tuneOpen, setTuneOpen] = useState(false)
  const [showAllDomains, setShowAllDomains] = useState(false)
  const [shelfTab, setShelfTab] = useState<ShelfTab>(() =>
    detail.sameTechniqueClips.length > 0 ? 'related'
      : annotations.length > 0 ? 'annotations' : 'provenance',
  )

  const timeRanges = annotations.filter(
    row => row.annotation.scopeType === 'TIME_RANGE'
      && row.annotation.startMs != null && row.annotation.endMs != null,
  )
  const allAnnotatedDomains = [...new Set(annotations.map(row => row.domainSlug))]
  const initialSegRow = timeRanges[0]

  const [segment, setSegment] = useState<AnnotationDto | undefined>(initialSegRow?.annotation)
  const [item, setItem] = useState<PromptReferenceItemInput>(() => ({
    assetId: asset.id,
    ...(initialSegRow
      ? { annotationIds: [initialSegRow.annotation.id], borrow: [initialSegRow.domainSlug] }
      : allAnnotatedDomains.length ? { borrow: allAnnotatedDomains } : {}),
  }))

  function selectSegment(row: AssetDetail['annotationsWithTechniques'][number] | undefined) {
    setSegment(row?.annotation)
    onActiveRangeChange?.(
      row?.annotation.startMs != null && row.annotation.endMs != null
        ? { startMs: row.annotation.startMs, endMs: row.annotation.endMs }
        : undefined,
    )
    setEditedPrompt(null)
    setItem(prev => {
      const next: PromptReferenceItemInput = {
        assetId: asset.id,
        ...(prev.doNotBorrow?.length ? { doNotBorrow: prev.doNotBorrow } : {}),
      }
      if (row) {
        next.annotationIds = [row.annotation.id]
        next.borrow = [row.domainSlug]
      } else if (allAnnotatedDomains.length) {
        next.borrow = allAnnotatedDomains
      }
      return next
    })
  }

  const compiledItem: PromptReferenceItemInput = {
    ...item,
    ...(resolveDoNotBorrow(item.doNotBorrow, locale) ? { doNotBorrow: resolveDoNotBorrow(item.doNotBorrow, locale) } : {}),
  }
  const request: CompilePromptRequest = { items: [compiledItem], purpose, target, locale }
  const enabled = capabilities.canExportPrompt && !!purpose.trim()
  const preview = usePromptPreview(enabled ? request : null)
  const autoText = preview?.result?.prompt ?? ''
  const displayPrompt = editedPrompt ?? autoText

  const activeSegRow = segment ? annotations.find(r => r.annotation.id === segment.id) : undefined
  const activeSegLabel = segment?.startMs != null && segment.endMs != null
    ? `${fmtClock(segment.startMs)}–${fmtClock(segment.endMs)}` : undefined
  const activeSegBadge = activeSegRow
    ? (activeSegLabel ?? (locale === 'en' ? activeSegRow.technique.nameEn : activeSegRow.technique.nameZh))
    : (asset.mediaType === 'VIDEO' ? t('fullClip') : t('allTags'))

  const basket = useSyncExternalStore(basketStore.subscribe, basketStore.getSnapshot, basketStore.getSnapshot)
  const inBasket = basket.items.some(entry => entry.assetId === asset.id)

  function toggleBasket() {
    if (!capabilities.canExportPrompt) { notify(t('blocked')); return }
    if (inBasket) {
      basketStore.remove(asset.id)
      notify(t('removed'))
      return
    }
    const ok = basketStore.add({
      ...item,
      code: asset.code,
      licenseType: asset.licenseType,
      title: asset.title,
      mediaType: asset.mediaType,
      currentVersion: isBookmark(asset) ? undefined : asset.currentVersion,
      segmentLabel: activeSegLabel,
    })
    notify(ok ? t('added') : t('full'))
  }

  useShortcut('b', toggleBasket, capabilities.canExportPrompt && !confirmOpen, asset.id)

  function refreshCitations() {
    void referenceApi<CitationDto[]>('assets/' + asset.id + '/citations').then(setCitations).catch(() => notify(t('error')))
  }

  function flashPromptTextarea() {
    const ta = promptRef.current
    if (!ta) return
    ta.classList.remove('flash')
    void ta.offsetWidth
    ta.classList.add('flash')
    setTimeout(() => ta.classList.remove('flash'), 520)
  }

  const motionEntries: [string, string][] = []
  if (asset.motionParams) {
    const p = asset.motionParams
    if (p.durationMs != null) motionEntries.push([t('duration'), `${p.durationMs} ms`])
    if (p.delayMs != null) motionEntries.push([t('delay'), `${p.delayMs} ms`])
    if (p.easing) motionEntries.push([t('easing'), p.easing])
    if (p.spring) {
      const vals = (['stiffness', 'damping', 'mass'] as const)
        .filter(k => p.spring?.[k] != null).map(k => `${t(k)} ${p.spring?.[k]}`)
      if (vals.length) motionEntries.push([t('spring'), vals.join(' · ')])
    }
    if (p.displacement) motionEntries.push([t('displacement'), `x ${p.displacement.x} · y ${p.displacement.y}`])
  }

  const borrowDomains = item.borrow ?? []
  const avoidKeys = (item.doNotBorrow ?? []).map(normalizeAvoidKey)
  const allBorrowDomains: readonly DomainSlug[] = [...new Set([...PRIMARY_DOMAIN_SLUGS, ...allAnnotatedDomains, ...borrowDomains])]
  const visibleDomains: readonly DomainSlug[] = allAnnotatedDomains.length && !showAllDomains
    ? [...new Set([...allAnnotatedDomains, ...borrowDomains])]
    : allBorrowDomains
  const hasMoreDomains = !!allAnnotatedDomains.length && visibleDomains.length < allBorrowDomains.length
  const activeDimsSummary = borrowDomains.length
    ? borrowDomains.map(slug => t(slug)).join('·')
    : t('allDomains')

  const hasAiTag = annotations.some(row => row.annotation.state === 'AI')
  const nonInspoWarnings = (preview?.result?.warnings ?? []).filter(w => w.code !== 'INSPIRATION_GUARDRAIL')
  const isExternalInspo = asset.licenseType === 'EXTERNAL_INSPIRATION'
  const showLicenseGuard = isExternalInspo || !!asset.licenseInfo

  const useMoodTags = [...new Set([...asset.useTags, ...asset.styleTags])]
  const uniqueColors = [...new Set(asset.dominantColors)]
  const capturedDate = new Date(asset.createdAt).toLocaleDateString(locale)
  const citeCountDisplay = Math.max(asset.citationCount, citations.length)

  const splitClass = stepDir > 0 ? 'detail-split step-next' : stepDir < 0 ? 'detail-split step-prev' : 'detail-split'

  return (
    <div className={splitClass}>
      <div
        className="detail-main"
        onScroll={event => onScrollState(event.currentTarget.scrollTop > 6)}
      >
        <AssetStage
          asset={asset}
          segment={segment}
          timeRanges={timeRanges}
          onSelectSegment={selectSegment}
          sandboxCaptureRef={sandboxCaptureRef}
        />

        {canEditCover && (
          <div className="dstage-cover-bar">
            <input
              ref={coverInputRef}
              type="file"
              hidden
              accept={COVER_IMAGE_MIMES.join(',')}
              disabled={coverBusy}
              onChange={e => {
                const picked = e.currentTarget.files?.[0]
                if (picked) void handleCoverFile(picked)
                e.currentTarget.value = ''
              }}
            />
            {asset.mediaType === 'UI_MOTION' && asset.motionKind === 'CODE' && (
              <Button
                size="sm"
                variant="secondary"
                disabled={coverBusy}
                onClick={() => void handleCaptureCover()}
              >
                <Camera />
                <span>{t('captureCover')}</span>
              </Button>
            )}
            <Button
              size="sm"
              variant={asset.mediaType === 'UI_MOTION' && asset.motionKind === 'CODE' ? 'ghost' : 'secondary'}
              disabled={coverBusy}
              onClick={() => coverInputRef.current?.click()}
            >
              <ImagePlus />
              <span>{asset.thumbHash ? t('replaceCover') : t('setCover')}</span>
            </Button>
            {asset.thumbHash && (
              <Button
                size="sm"
                variant="ghost"
                disabled={coverBusy}
                onClick={() => void handleRemoveCover()}
              >
                <Trash2 />
                <span>{t('removeCover')}</span>
              </Button>
            )}
            <span className="dstage-cover-hint">
              {coverBusy || coverPending ? t('coverUpdating') : t('coverPasteHint')}
            </span>
            {coverErr && <span className="dstage-cover-err" role="alert">{coverErr}</span>}
          </div>
        )}

        {(asset.whySaved || motionEntries.length > 0 || asset.motionParams?.specPoints?.length || asset.motionParams?.askAi) && (
          <div className="dcontext">
            {asset.whySaved && (
              <div className="dquote">
                <div className="dquote-text">{asset.whySaved}</div>
                <div className="dquote-foot">
                  {asset.origin === 'SEED' && (
                    <>
                      <span className="seed-origin-pill">{t('seedOriginBadge')}</span>
                      <span className="dot">·</span>
                    </>
                  )}
                  <time dateTime={asset.createdAt}>{capturedDate}</time>
                  {(asset.sourceDomain || asset.sourceUrl || asset.origin === 'SEED') && (
                    <>
                      <span className="dot">·</span>
                      {asset.sourceUrl && validLink(asset.sourceUrl)
                        ? <a href={asset.sourceUrl} target="_blank" rel="noopener noreferrer">{asset.sourceDomain || asset.sourceUrl}</a>
                        : <span>{asset.sourceDomain || t('seedSourcePack')}</span>}
                    </>
                  )}
                  <span className="dot">·</span>
                  <span>{spaceLabel}</span>
                  <span className="dquote-sp" />
                  <span>{citeCountDisplay} {t('citationUnit')}</span>
                </div>
              </div>
            )}

            {motionEntries.length > 0 && (
              <div className="dspec-grid" aria-label={t('motionSpecs')}>
                {motionEntries.map(([k, v]) => (
                  <div key={k} className="dspec-tile">
                    <span className="dspec-k">{k}</span>
                    <span className="dspec-v" title={v}>{v}</span>
                  </div>
                ))}
              </div>
            )}

            {(asset.motionParams?.specPoints?.length || asset.motionParams?.askAi) && (
              <div className="dquote" style={{ gap: 8 }}>
                {asset.motionParams?.specPoints && asset.motionParams.specPoints.length > 0 && (
                  <div>
                    <div className="dshelf-eyebrow" style={{ marginBottom: 4 }}>{t('specPointsTitle')}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {asset.motionParams.specPoints.map((pt, idx) => (
                        <span key={idx} className="tag-mini">• {pt}</span>
                      ))}
                    </div>
                  </div>
                )}
                {asset.motionParams?.askAi && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="dshelf-eyebrow" style={{ marginBottom: 2 }}>{t('askAiTitle')}</div>
                      <div style={{ fontSize: 13, color: 'var(--text)' }}>{asset.motionParams.askAi}</div>
                    </div>
                    {capabilities.canExportPrompt && (
                      <Button size="sm" variant="ghost" onClick={() => void copyText(asset.motionParams!.askAi!, t('copiedShort'))}>
                        <Copy /><span>{t('copyOneLiner')}</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <section className="dshelf" aria-label={t('details')}>
          <div className="dshelf-bar">
            <SpringSeg<ShelfTab>
              value={shelfTab}
              onChange={setShelfTab}
              ariaLabel={t('details')}
              options={[
                {
                  value: 'related',
                  label: t('tabRelated'),
                  badge: <span className="dshelf-cnt">{detail.sameTechniqueClips.length}</span>,
                },
                {
                  value: 'annotations',
                  label: t('tabTags'),
                  badge: <span className="dshelf-cnt">{annotations.length}</span>,
                  dot: hasAiTag ? <span className="dshelf-dot" title={t('aiSuggested')} /> : undefined,
                },
                {
                  value: 'provenance',
                  label: t('tabProvenance'),
                  badge: <span className="dshelf-cnt">{citations.length}</span>,
                },
              ]}
            />
          </div>

          <div className="dshelf-body">
            <div role="tabpanel" hidden={shelfTab !== 'related'}>
              {detail.sameTechniqueClips.length === 0 ? (
                <p className="dshelf-empty">{t('noRelated')}</p>
              ) : (
                <div className="dshelf-sub">
                  <div className="dshelf-eyebrow">{t('clips')}</div>
                  <div className="detail-clips">
                    {detail.sameTechniqueClips.map((clip, index) => (
                      <button
                        type="button"
                        className="detail-clip-card"
                        key={clip.id + index}
                        onClick={() => select(clip.id)}
                      >
                        <div className="detail-clip-thumb">
                          {clip.mediaType === 'UI_MOTION' ? (
                            <div className="detail-clip-motion" aria-hidden="true">
                              <Sparkles />
                              <span>{clip.code}</span>
                            </div>
                          ) : (
                            <AssetPreview id={clip.id}>
                              {other =>
                                isBookmark(other) || other.processState !== 'READY'
                                  ? <span className="detail-clip-motion"><Link />{other.sourceDomain || other.code}</span>
                                  : <img
                                      src={`/media/${encodeURIComponent(other.id)}/thumb_480/${other.currentVersion}`}
                                      alt={other.title || other.code}
                                      loading="lazy"
                                    />
                              }
                            </AssetPreview>
                          )}
                          {clip.startMs != null && clip.endMs != null && (
                            <span className="detail-clip-tm">{fmtClock(clip.startMs)}–{fmtClock(clip.endMs)}</span>
                          )}
                        </div>
                        <div className="detail-clip-meta">
                          <strong>{clip.title || clip.code}</strong>
                          <small>{clip.code}</small>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div role="tabpanel" hidden={shelfTab !== 'annotations'}>
              {annotations.length === 0 ? (
                <p className="dshelf-empty">{t('noTags')}</p>
              ) : (
                <div className="ann-list">
                  {annotations.map(row => {
                    const { annotation, technique, domainSlug } = row
                    const name = locale === 'en' ? technique.nameEn : technique.nameZh
                    const isTime = annotation.scopeType === 'TIME_RANGE'
                      && annotation.startMs != null && annotation.endMs != null
                    const isAi = annotation.state === 'AI'
                    const active = segment?.id === annotation.id
                    return (
                      <div key={annotation.id} className={`ann${isAi ? ' ai' : ''}${active ? ' is-selected' : ''}`}>
                        {isTime ? (
                          <button
                            type="button"
                            className="ann-tm-btn"
                            onClick={() => selectSegment(row)}
                          >
                            {fmtClock(annotation.startMs!)}–{fmtClock(annotation.endMs!)}
                          </button>
                        ) : (
                          <span className="tm">
                            {annotation.scopeType === 'REGION' ? t('regionTag') : t('fullFrame')}
                          </span>
                        )}
                        <div className="ann-info">
                          <strong>{name}</strong>
                          <span className="tag-mini">{t(domainSlug)}</span>
                          <span className="mono faint">{technique.code}</span>
                        </div>
                        <span className={isAi ? 'ann-state ai' : 'ann-state'}>
                          {isAi ? t('aiSuggested') : t('confirmed')}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div role="tabpanel" hidden={shelfTab !== 'provenance'}>
              <div className="dshelf-sub">
                <div className="dshelf-eyebrow">{t('assetMetadata')}</div>
                <dl className="dmeta-group">
                  {asset.origin === 'SEED' && (
                    <div className="dmeta-row">
                      <dt>{t('metaOrigin')}</dt>
                      <dd><span className="seed-origin-pill">{t('seedOriginBadge')}</span></dd>
                    </div>
                  )}
                  <div className="dmeta-row">
                    <dt>{t('metaCreated')}</dt>
                    <dd><time dateTime={asset.createdAt}>{new Date(asset.createdAt).toLocaleString(locale)}</time></dd>
                  </div>
                  {(asset.sourceUrl || asset.sourceDomain || asset.origin === 'SEED') && (
                    <div className="dmeta-row">
                      <dt>{t('metaSource')}</dt>
                      <dd>
                        {asset.sourceUrl && validLink(asset.sourceUrl)
                          ? <a href={asset.sourceUrl} target="_blank" rel="noopener noreferrer">{asset.sourceDomain || asset.sourceUrl}</a>
                          : (asset.sourceDomain || t('seedSourcePack'))}
                      </dd>
                    </div>
                  )}
                  <div className="dmeta-row">
                    <dt>{t('metaLicense')}</dt>
                    <dd>
                      <LicenseBadge license={asset.licenseType} />
                      {asset.licenseInfo && <span className="faint">{asset.licenseInfo}</span>}
                    </dd>
                  </div>
                  {useMoodTags.length > 0 && (
                    <div className="dmeta-row">
                      <dt>{t('metaTags')}</dt>
                      <dd>
                        {useMoodTags.map(tag => (
                          <span key={tag} className="tag-mini">{formatFacetTag(tag, locale)}</span>
                        ))}
                      </dd>
                    </div>
                  )}
                  {uniqueColors.length > 0 && (
                    <div className="dmeta-row">
                      <dt>{t('metaColors')}</dt>
                      <dd>
                        {uniqueColors.map(hex => (
                          <span key={hex} className="detail-swatch" style={{ background: hex }} title={hex} />
                        ))}
                      </dd>
                    </div>
                  )}
                  <div className="dmeta-row">
                    <dt>{t('metaSpace')}</dt>
                    <dd>
                      <span>{spaceLabel}</span>
                      <span className="faint">· {t('metaCites')} {citeCountDisplay}</span>
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="dshelf-sub">
                <div className="dshelf-eyebrow">{t('citationHistory')}</div>
                <div className="dcites-card">
                  {!citations.length ? (
                    <p className="dshelf-empty">{t('noCitationsHint')}</p>
                  ) : (
                    citations.map(c => (
                      <div key={c.id} className="ref-line">
                        <div className="ref-row">
                          <span className={c.grantId ? 'ref-cite-badge ref-cite-agent' : 'ref-cite-badge'}>
                            {c.grantId
                              ? <><Bot style={{ width: 12, height: 12, display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{t('mcpAgent')}</>
                              : userId && c.userId === userId ? t('you') : t('teamMember')}
                          </span>
                          <span>{t(c.source)}{c.target ? ` → ${t(c.target)}` : ''}</span>
                        </div>
                        <time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleString(locale)}</time>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <aside className="detail-side">
        <div className="dside-scroll">
          <div className="dside-hd">
            <span className="dside-title">{t('promptStudio')}</span>
            <span className="dside-seg-badge" title={activeSegBadge}>{activeSegBadge}</span>
          </div>

          {capabilities.canExportPrompt ? (
            <>
              <div className="dinsp-card">
                {annotations.length > 0 && (
                  <div className="dinsp-row">
                    <span className="dinsp-lbl">{t('segment')}</span>
                    <div className="dinsp-pills">
                      {annotations.map(row => {
                        const { annotation, technique } = row
                        const name = locale === 'en' ? technique.nameEn : technique.nameZh
                        const active = segment?.id === annotation.id
                        const isTime = annotation.startMs != null && annotation.endMs != null
                        return (
                          <button
                            type="button"
                            key={annotation.id}
                            className={active ? 'dinsp-pill on' : 'dinsp-pill'}
                            aria-pressed={active}
                            onClick={() => selectSegment(row)}
                          >
                            {isTime && <span className="tm">{fmtClock(annotation.startMs!)}–{fmtClock(annotation.endMs!)}</span>}
                            <span>{name}</span>
                            {annotation.state === 'AI' && <span className="faint" style={{ fontSize: 10.5 }}>AI</span>}
                          </button>
                        )
                      })}
                      <button
                        type="button"
                        className={!segment ? 'dinsp-pill on' : 'dinsp-pill'}
                        aria-pressed={!segment}
                        onClick={() => selectSegment(undefined)}
                      >
                        {asset.mediaType === 'VIDEO' ? t('fullClip') : t('allTags')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="dinsp-row inline">
                  <label className="dinsp-lbl" htmlFor={targetInputId}>{t('target')}</label>
                  <select
                    id={targetInputId}
                    className="dinsp-select"
                    value={target}
                    onChange={e => {
                      setEditedPrompt(null)
                      setTarget(PromptTargetSchema.parse(e.target.value))
                    }}
                  >
                    {PromptTargetSchema.options.map(opt => (
                      <option key={opt} value={opt}>{t(opt)}</option>
                    ))}
                  </select>
                </div>

                <div className="dinsp-row inline">
                  <label className="dinsp-lbl" htmlFor={purposeInputId}>{t('useCase')}</label>
                  <input
                    id={purposeInputId}
                    className="dinsp-in"
                    value={purpose}
                    required
                    placeholder={t('defaultPurpose')}
                    onChange={e => {
                      setEditedPrompt(null)
                      setPurpose(e.target.value)
                    }}
                  />
                </div>
              </div>

              {nonInspoWarnings.length > 0 && (
                <ConflictWarnings warnings={nonInspoWarnings} />
              )}

              <div className={tuneOpen ? 'dinsp-tune open' : 'dinsp-tune'}>
                <button
                  type="button"
                  className="dinsp-tune-hd"
                  aria-expanded={tuneOpen}
                  onClick={() => setTuneOpen(v => !v)}
                >
                  <span className="dinsp-tune-lbl">{t('dimensionsAndAvoid')}</span>
                  <span className="dinsp-tune-sum">
                    <span className="dinsp-sum-tag">{activeDimsSummary}</span>
                    {avoidKeys.length > 0 && (
                      <span className="dinsp-sum-tag">
                        {locale === 'en' ? `${avoidKeys.length} avoided` : `${t('avoidedPrefix')} ${avoidKeys.length} ${t('avoidedUnit')}`}
                      </span>
                    )}
                    {showLicenseGuard && (
                      <span className="dinsp-sum-tag lock" title={isExternalInspo ? t('inspiration') : (asset.licenseInfo ?? '')}>
                        <Lock />
                      </span>
                    )}
                  </span>
                  <span className="dinsp-tune-chev" aria-hidden="true"><ChevronDown /></span>
                </button>
                <div className="dinsp-tune-body" hidden={!tuneOpen}>
                  <div className="dinsp-subgrp">
                    <span className="dinsp-subgrp-lbl">{t('borrow')}</span>
                    <div className="dinsp-pills">
                      {visibleDomains.map(slug => {
                        const on = borrowDomains.includes(slug)
                        return (
                          <button
                            type="button"
                            key={slug}
                            className={on ? 'dinsp-pill dim-on' : 'dinsp-pill'}
                            aria-pressed={on}
                            onClick={() => {
                              setEditedPrompt(null)
                              setItem(prev => ({ ...prev, borrow: toggleList(prev.borrow ?? [], slug) }))
                            }}
                          >
                            {on && <Check />}
                            <span>{t(slug)}</span>
                          </button>
                        )
                      })}
                      {hasMoreDomains && (
                        <button
                          type="button"
                          className="ref-more-dims"
                          onClick={() => setShowAllDomains(true)}
                        >
                          + {t('allDomains')}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="dinsp-subgrp">
                    <span className="dinsp-subgrp-lbl">{t('avoid')}</span>
                    <div className="dinsp-pills">
                      {AVOID_KEYS.map(key => {
                        const on = avoidKeys.includes(key)
                        return (
                          <ChoiceChip
                            key={key}
                            selected={on}
                            onClick={() => {
                              setEditedPrompt(null)
                              setItem(prev => ({ ...prev, doNotBorrow: toggleList(avoidKeys, key) }))
                            }}
                          >
                            {on && <Check />}
                            <span>{t(key)}</span>
                          </ChoiceChip>
                        )
                      })}
                      {showLicenseGuard && (
                        <span
                          className="dinsp-pill locked"
                          title={isExternalInspo ? t('inspiration') : (asset.licenseInfo ?? '')}
                        >
                          <Lock />
                          <span>{isExternalInspo ? t('borrowTechOnly') : t('licenseAttribution')}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="dinsp-subgrp">
                    <span className="dinsp-subgrp-lbl">{t('quickUsePresets')}</span>
                    <div className="dinsp-pills">
                      {(['presetOpening', 'presetHero', 'presetMotion'] as const).map(key => {
                        const label = t(key)
                        return (
                          <button
                            type="button"
                            key={key}
                            className={purpose === label ? 'dinsp-pill on' : 'dinsp-pill'}
                            onClick={() => {
                              setEditedPrompt(null)
                              setPurpose(label)
                            }}
                          >
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="dprompt-card">
                <div className="dprompt-hd">
                  <span className="dprompt-hd-l">
                    <span>{t('promptPreview')}</span>
                    <span className="faint" style={{ fontWeight: 400 }}>
                      {editedPrompt !== null ? t('edited') : t('editable')}
                    </span>
                  </span>
                  {editedPrompt !== null && (
                    <button type="button" className="edited" onClick={() => setEditedPrompt(null)}>
                      {t('resetAuto')}
                    </button>
                  )}
                </div>
                <textarea
                  ref={promptRef}
                  id="dprompt"
                  spellCheck={false}
                  aria-label={t('editPrompt')}
                  value={
                    !enabled ? t('purposeRequired')
                      : preview?.error ? t('unavailable')
                        : displayPrompt || t('compiling')
                  }
                  readOnly={!enabled || !!preview?.error}
                  onChange={event => setEditedPrompt(event.target.value)}
                />
                <div className="dprompt-ft">
                  <span>{t('autoLogCitation')}</span>
                  <span>{displayPrompt.length} {t('charsUnit')}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="dlocked-box" role="status">
              <Lock />
              <div>{t('blocked')}</div>
            </div>
          )}
        </div>

        {capabilities.canExportPrompt && (
          <div className="dside-foot">
            <QuickCopyButton
              assetId={asset.id}
              request={request}
              overrideText={editedPrompt ?? undefined}
              disabled={!enabled}
              onCopied={flashPromptTextarea}
              onCited={refreshCitations}
            />
            <Button
              aria-keyshortcuts="B"
              aria-pressed={inBasket}
              {...(inBasket && { className: 'saved-btn' })}
              onClick={toggleBasket}
            >
              {inBasket ? <Check /> : <ShoppingBasket />}
              <span>{inBasket ? t('inBasket') : t('add')}</span>
              <kbd>B</kbd>
            </Button>
          </div>
        )}
      </aside>

      {feedback}
    </div>
  )
}

function MarkdownSpecModal({ asset, markdownSpec, onClose }: {
  asset: AssetDto; markdownSpec: string; onClose: () => void
}) {
  const { t } = useCopy()
  const { copyText, feedback } = useCopyAction()
  const origin = typeof location === 'undefined' ? '' : location.origin
  const specUrl = `${origin}/api/v1/assets/${asset.id}.md`
  return (
    <ReferencePanel variant="wide" title={`${t('specTitle')} · #${asset.code}`} onClose={onClose}
      footer={
        <div className="ref-row">
          <Button variant="primary" onClick={() => void copyText(markdownSpec, t('mdCopied'))}>
            <Copy />{t('copyMdRaw')}
          </Button>
          <Button onClick={() => void copyText(specUrl, t('linkCopied'))}>
            <Link />{t('copyMdLink')}
          </Button>
        </div>
      }>
      <div className="ref-spec-note">
        <code className="ref-code">GET /api/v1/assets/{asset.id}.md</code> · {t('specParity')}
      </div>
      <pre className="ref-spec-pre">{markdownSpec}</pre>
      {feedback}
    </ReferencePanel>
  )
}

function ArchiveConfirmation({ asset, onClose, archived }: {
  asset: AssetDto; onClose: () => void; archived: (tombstone: AssetTombstoneDto) => void
}) {
  const { t } = useCopy()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function submit() {
    if (!reason.trim() || busy) return
    setBusy(true)
    try {
      const result = await referenceApi('assets/' + asset.id + '/archive', 'POST', { confirm: true, reason: reason.trim() })
      archived(AssetTombstoneDtoSchema.parse(result))
    } catch { setFailed(true); setBusy(false) }
  }
  return (
    <ReferencePanel compact title={t('archive') + ' ' + asset.code} onClose={() => { if (!busy) onClose() }}>
      <p>{t('explainArchive')}</p>
      <div className="ref-preset-row">
        {(['archivePreset1', 'archivePreset2', 'archivePreset3', 'archivePreset4'] as const).map(key => (
          <button type="button" key={key} className="ref-preset" onClick={() => setReason(t(key))}>{t(key)}</button>
        ))}
      </div>
      <label className="field">{t('reason')}
        <textarea required rows={3} className="ref-textarea" value={reason} onChange={e => setReason(e.target.value)} />
      </label>
      {failed && <p role="alert">{t('error')}</p>}
      <div className="ref-row">
        <Button disabled={busy} onClick={onClose}>{t('cancel')}</Button>
        <Button disabled={busy || !reason.trim()} variant="danger" onClick={() => void submit()}>{t('confirm')}</Button>
      </div>
    </ReferencePanel>
  )
}
