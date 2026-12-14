import {
  AssetTombstoneDtoSchema, type AnnotationDto, type AssetDto, type AssetTombstoneDto, type CitationDto,
  type CompilePromptRequest, type PromptReferenceItemInput, type PromptTarget,
} from '@glim/contracts'
import { Archive, Link, ShoppingBasket } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MotionSandbox } from '../../components/sandbox/index.js'
import { Button } from '../../components/ui/Button.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { basketStore } from '../basket/basket-store.js'
import { FavoriteButton } from '../collections/FavoriteButton.js'
import { AssetTombstoneView } from './AssetTombstoneView.js'
import { useCopyAction } from './ClipboardCopyFallbackDialog.js'
import { QuickCopyButton } from './QuickCopyButton.js'
import { useCopy } from './copy.js'
import { ArchivedError, referenceApi, usePromptPreview, type AssetDetail } from './reference-api.js'
import { ConflictWarnings, DimensionFields, ReferencePanel, TargetField } from './reference-ui.js'

export type AssetDetailDrawerProps = ({ assetId: string } | { asset: Pick<AssetDto, 'id'> }) & {
  open?: boolean
  onClose: () => void
  onOpenAsset?: (assetId: string) => void
  onArchived?: (tombstone: AssetTombstoneDto) => void
}

export function AssetDetailDrawer(props: AssetDetailDrawerProps) {
  const id = 'asset' in props ? props.asset.id : props.assetId
  return props.open === false ? null : <MountedDrawer key={id} {...props} initialId={id} />
}

function MountedDrawer({ initialId, onClose, onOpenAsset, onArchived }: AssetDetailDrawerProps & { initialId: string }) {
  const { t } = useCopy()
  const [assetId, setAssetId] = useState(initialId)
  const [detail, setDetail] = useState<AssetDetail | AssetTombstoneDto | 'error'>()
  useLayoutEffect(() => {
    playbackCoordinator.enterDetailMutex(assetId)
    return () => playbackCoordinator.exitDetailMutex(assetId)
  }, [assetId])
  useEffect(() => {
    const controller = new AbortController()
    void referenceApi<AssetDetail>('assets/' + encodeURIComponent(assetId), 'GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setDetail(data) })
      .catch(error => {
        if (!controller.signal.aborted) setDetail(error instanceof ArchivedError ? error.tombstone : 'error')
      })
    return () => controller.abort()
  }, [assetId])
  function archived(tombstone: AssetTombstoneDto) {
    basketStore.remove(tombstone.id)
    setDetail(tombstone)
    onArchived?.(tombstone)
  }
  return <ReferencePanel title={t('details')} onClose={onClose} assetId={assetId}>
    {!detail ? <p role="status">{t('loading')}</p> : detail === 'error' ? <p role="alert">{t('unavailable')}</p>
      : 'status' in detail ? <AssetTombstoneView tombstone={detail} />
        : <DetailContent key={assetId} detail={detail} archived={archived}
          select={onOpenAsset ?? (next => { setDetail(undefined); setAssetId(next) })} />}
  </ReferencePanel>
}

function AssetMedia({ asset, segment }: { asset: AssetDto; segment: AnnotationDto | undefined }) {
  const video = useRef<HTMLVideoElement>(null)
  const { reducedMotion, detailOwnerId } = useSyncExternalStore(playbackCoordinator.subscribe,
    playbackCoordinator.getSnapshot, playbackCoordinator.getSnapshot)
  const paused = detailOwnerId !== asset.id
  const path = (variant: string) => `/media/${asset.id}/${variant}/${asset.currentVersion}`
  useEffect(() => {
    const player = video.current
    if (!player) return
    player.pause()
    if (paused || segment?.startMs == null || segment.endMs == null) return
    const start = segment.startMs / 1000
    const end = segment.endMs / 1000
    function seek() {
      if (!player) return
      player.currentTime = start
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
  }, [segment, paused, reducedMotion])
  if (asset.mediaType === 'IMAGE') return <img className="ref-media" src={path('thumb_640')} alt={asset.title ?? asset.code} />
  if (asset.mediaType === 'UI_MOTION' && asset.motionKind && asset.motionKind !== 'RECORDING') {
    return <MotionSandbox className="ref-motion" mode="immediate" motionKind={asset.motionKind} motionCode={asset.motionCode}
      motionIdea={asset.motionIdea} motionParams={asset.motionParams} paused={paused} reducedMotion={reducedMotion}
      sandboxOrigin={import.meta.env.VITE_SANDBOX_ORIGIN ?? null} />
  }
  return <video ref={video} className="ref-media" muted controls playsInline preload="metadata" aria-label={asset.title ?? asset.code}
    poster={path('poster')} src={path('original')} />
}

function DetailContent({ detail, select, archived }: {
  detail: AssetDetail; select: (id: string) => void; archived: (tombstone: AssetTombstoneDto) => void
}) {
  const { asset, capabilities, annotationsWithTechniques: annotations } = detail
  const { locale, t } = useCopy()
  const { feedback, notify, copyText } = useCopyAction()
  const [confirm, setConfirm] = useState(false)
  const [citations, setCitations] = useState(detail.citations)
  const [target, setTarget] = useState<PromptTarget>(asset.mediaType === 'VIDEO' ? 'VIDEO_GEN'
    : asset.mediaType === 'IMAGE' ? 'IMAGE_GEN' : 'CODE_AGENT')
  const [purpose, setPurpose] = useState(t('defaultPurpose'))
  const [item, setItem] = useState<PromptReferenceItemInput>({
    assetId: asset.id, ...(annotations.length && { borrow: [...new Set(annotations.map(row => row.domainSlug))] }),
  })
  const [segment, setSegment] = useState(annotations.find(row => row.annotation.scopeType === 'TIME_RANGE')?.annotation)
  const request: CompilePromptRequest = { items: [item], purpose, target, locale }
  const enabled = capabilities.canExportPrompt && !!purpose.trim()
  const preview = usePromptPreview(enabled ? request : null)
  function add() {
    const ok = basketStore.add({ ...item, code: asset.code, licenseType: asset.licenseType })
    notify(ok ? t('added') : t('full'))
  }
  function refreshCitations() {
    void referenceApi<CitationDto[]>('assets/' + asset.id + '/citations').then(setCitations).catch(() => notify(t('error')))
  }
  return <>
    <div className="ref-row ref-split">
      <h2 className="ref-grow"><span className="ref-code">{asset.code}</span> {asset.title}</h2>
      <LicenseBadge license={asset.licenseType} />
    </div>
    <AssetMedia asset={asset} segment={segment} />
    {asset.whySaved && <section><h3>{t('why')}</h3><p>{asset.whySaved}</p></section>}
    {annotations.length > 0 && <section>
      <h3>{t('annotations')}</h3>
      <div className="ref-row">
        {annotations.some(row => row.annotation.scopeType === 'TIME_RANGE') &&
          <Button size="sm" aria-pressed={!segment} onClick={() => setSegment(undefined)}>{t('whole')}</Button>}
        {annotations.map(({ annotation, technique }) => {
          const name = locale === 'en' ? technique.nameEn : technique.nameZh
          return annotation.startMs != null && annotation.endMs != null
            ? <Button size="sm" key={annotation.id} aria-pressed={segment?.id === annotation.id}
              onClick={() => setSegment(annotation)}>{name} · {annotation.startMs / 1000}s–{annotation.endMs / 1000}s</Button>
            : <span key={annotation.id}>{technique.code} · {name}</span>
        })}
      </div>
    </section>}
    {capabilities.canExportPrompt ? <>
      <ConflictWarnings warnings={preview?.result?.warnings ?? []} inspiration={asset.licenseType === 'EXTERNAL_INSPIRATION'} />
      <DimensionFields item={item} onChange={setItem} />
      <div className="ref-form">
        <label className="field">{t('purpose')}<input className="input" value={purpose} required onChange={e => setPurpose(e.target.value)} /></label>
        <TargetField value={target} onChange={setTarget} />
      </div>
      <section><h3>{t('preview')}</h3>
        <pre className="ref-preview">{!enabled ? t('purposeRequired') : preview?.error ? t('unavailable') :
          preview?.result?.prompt ?? t('compiling')}</pre>
      </section>
    </> : <p role="status">{t('blocked')}</p>}
    <div className="ref-row">
      {capabilities.canExportPrompt && <>
        <QuickCopyButton assetId={asset.id} request={request} disabled={!enabled} onCited={refreshCitations} />
        <Button onClick={add}><ShoppingBasket />{t('add')}</Button>
        <Button onClick={() => void copyText(`${location.origin}/api/v1/assets/${asset.id}.md`, t('linkCopied'))}>
          <Link />{t('md')}
        </Button>
      </>}
      <FavoriteButton assetId={asset.id} />
    </div>
    <section><h3>{t('clips')}</h3>
      {detail.sameTechniqueClips.length === 0 && <p>{t('none')}</p>}
      {detail.sameTechniqueClips.map((clip, index) => <button className="ref-line" key={clip.id + index} onClick={() => select(clip.id)}>
        <span className="ref-code">{clip.code}</span> {clip.title}
        {clip.startMs != null && clip.endMs != null && <small>{clip.startMs / 1000}s–{clip.endMs / 1000}s</small>}
      </button>)}
    </section>
    <section><h3>{t('history')}</h3>
      {!citations.length && <p>{t('none')}</p>}
      {citations.map(c => <p key={c.id} className="ref-line">
        <span>{t(c.source)} · {c.userId}{c.grantId && ` · ${c.grantId}`}</span>
        <time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleString(locale)}</time>
      </p>)}
    </section>
    {capabilities.canArchive && <div><Button variant="danger" onClick={() => setConfirm(true)}><Archive />{t('archive')}</Button></div>}
    {confirm && <ArchiveConfirmation asset={asset} onClose={() => setConfirm(false)} archived={archived} />}
    {feedback}
  </>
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
  return <ReferencePanel compact title={t('archive') + ' ' + asset.code} onClose={() => { if (!busy) onClose() }}>
    <p>{t('explainArchive')}</p>
    <label className="field">{t('reason')}<textarea required rows={3} className="ref-textarea"
      value={reason} onChange={e => setReason(e.target.value)} /></label>
    {failed && <p role="alert">{t('error')}</p>}
    <div className="ref-row">
      <Button disabled={busy} onClick={onClose}>{t('cancel')}</Button>
      <Button disabled={busy || !reason.trim()} variant="danger" onClick={() => void submit()}>{t('confirm')}</Button>
    </div>
  </ReferencePanel>
}
