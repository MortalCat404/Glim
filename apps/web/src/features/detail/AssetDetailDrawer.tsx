import {
  AssetTombstoneDtoSchema, type AnnotationDto, type AssetDto, type AssetTombstoneDto, type CitationDto,
  type CompilePromptRequest, type PromptReferenceItemInput, type PromptTarget,
} from '@glim/contracts'
import { Archive, Bot, Check, Copy, FileCode2, Link, RotateCcw, ShoppingBasket, Sparkles } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MotionSandbox } from '../../components/sandbox/index.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { Button } from '../../components/ui/Button.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { basketStore } from '../basket/basket-store.js'
import { FavoriteButton } from '../collections/FavoriteButton.js'
import { validLink } from '../capture/shortcuts.js'
import { formatFacetTag } from '../search/copy.js'
import { AssetPreview, ExternalReference, isBookmark } from './AssetPreview.js'
import { AssetTombstoneView } from './AssetTombstoneView.js'
import { useCopyAction } from './ClipboardCopyFallbackDialog.js'
import { QuickCopyButton } from './QuickCopyButton.js'
import { useCopy } from './copy.js'
import { ArchivedError, loadAssetDetail, referenceApi, usePromptPreview, type AssetDetail } from './reference-api.js'
import {
  ConflictWarnings, DimensionFields, ReferencePanel, resolveDoNotBorrow, TargetField, useShortcut,
} from './reference-ui.js'

export type AssetDetailDrawerProps = ({ assetId: string } | { asset: Pick<AssetDto, 'id'> }) & {
  userId?: string | undefined
  initialDetail?: AssetDetail
  open?: boolean
  onClose: () => void
  onOpenAsset?: (assetId: string) => void
  onArchived?: (tombstone: AssetTombstoneDto) => void
}

function fmtClock(ms: number) {
  const total = Math.max(0, Math.round(ms / 100) / 10)
  const mins = Math.floor(total / 60)
  const secs = total - mins * 60
  return mins > 0 ? `${mins}:${secs.toFixed(1).padStart(4, '0')}` : `${secs.toFixed(1)}s`
}

export function AssetDetailDrawer(props: AssetDetailDrawerProps) {
  const id = 'asset' in props ? props.asset.id : props.assetId
  return props.open === false ? null : <MountedDrawer key={id} {...props} initialId={id} />
}

function MountedDrawer({
  initialId, initialDetail, userId, onClose, onOpenAsset, onArchived,
}: AssetDetailDrawerProps & { initialId: string }) {
  const { t } = useCopy()
  const [assetId, setAssetId] = useState(initialId)
  const [localDetail, setDetail] = useState<AssetDetail | AssetTombstoneDto | 'error'>()
  const detail = localDetail ?? (initialDetail?.asset.id === assetId ? initialDetail : undefined)
  const [specOpen, setSpecOpen] = useState(false)
  useLayoutEffect(() => {
    playbackCoordinator.enterDetailMutex(assetId)
    return () => playbackCoordinator.exitDetailMutex(assetId)
  }, [assetId])
  useEffect(() => {
    if (initialDetail?.asset.id === assetId) return
    const controller = new AbortController()
    void loadAssetDetail(assetId, controller.signal)
      .then(data => { if (!controller.signal.aborted) setDetail(data) })
      .catch(error => {
        if (!controller.signal.aborted) setDetail(error instanceof ArchivedError ? error.tombstone : 'error')
      })
    return () => controller.abort()
  }, [assetId, initialDetail])

  function archived(tombstone: AssetTombstoneDto) {
    basketStore.remove(tombstone.id)
    setDetail(tombstone)
    onArchived?.(tombstone)
  }

  const loaded = detail && detail !== 'error' && !('status' in detail) ? detail : undefined
  const spaceLabel = loaded
    ? loaded.asset.spaceType === 'TEAM_PUBLIC' ? t('spacePublic')
      : loaded.asset.spaceType === 'PROJECT_SPACE' ? t('spaceProject') : t('spaceDraft')
    : undefined

  return (
    <>
      <ReferencePanel variant="sheet"
        title={loaded ? (loaded.asset.title || loaded.asset.code) : t('details')}
        {...(loaded && { subtitle: `#${loaded.asset.code}` })}
        headerExtra={loaded && (
          <>
            <LicenseBadge license={loaded.asset.licenseType} />
            {spaceLabel && <span className="ref-space-pill">{spaceLabel}</span>}
            <FavoriteButton assetId={loaded.asset.id} userId={userId} unified />
            {loaded.capabilities.canExportPrompt && loaded.markdownSpec != null && (
              <Button size="sm" variant="ghost" onClick={() => setSpecOpen(true)}>
                <FileCode2 />{t('md')}
              </Button>
            )}
          </>
        )}
        onClose={onClose} assetId={assetId}>
        {!detail ? (
          <div className="ref-content"><p role="status">{t('loading')}</p></div>
        ) : detail === 'error' ? (
          <div className="ref-content"><p role="alert">{t('unavailable')}</p></div>
        ) : 'status' in detail ? (
          <AssetTombstoneView tombstone={detail} />
        ) : (
          <DetailContent key={assetId} detail={detail} userId={userId} archived={archived}
            select={onOpenAsset ?? (next => { setDetail(undefined); setAssetId(next) })} />
        )}
      </ReferencePanel>
      {specOpen && loaded?.capabilities.canExportPrompt && loaded.markdownSpec != null && (
        <MarkdownSpecModal asset={loaded.asset} markdownSpec={loaded.markdownSpec} onClose={() => setSpecOpen(false)} />
      )}
    </>
  )
}

function AssetMedia({
  asset, segment, timeRanges, onSelectSegment,
}: {
  asset: AssetDto
  segment: AnnotationDto | undefined
  timeRanges: AssetDetail['annotationsWithTechniques']
  onSelectSegment: (row: AssetDetail['annotationsWithTechniques'][number] | undefined) => void
}) {
  const { locale, t } = useCopy()
  const video = useRef<HTMLVideoElement>(null)
  const [imgFallback, setImgFallback] = useState(false)
  const [playheadPct, setPlayheadPct] = useState(0)
  const { reducedMotion, detailOwnerId } = useSyncExternalStore(playbackCoordinator.subscribe,
    playbackCoordinator.getSnapshot, playbackCoordinator.getSnapshot)
  const paused = detailOwnerId !== asset.id
  const path = (variant: string) => `/media/${encodeURIComponent(asset.id)}/${variant}/${asset.currentVersion}`

  useEffect(() => {
    const player = video.current
    if (!player) return
    function onTime() {
      if (!player) return
      const dur = player.duration || (asset.durationMs ? asset.durationMs / 1000 : 0)
      if (dur > 0) setPlayheadPct(Math.min(100, Math.max(0, (player.currentTime / dur) * 100)))
    }
    player.addEventListener('timeupdate', onTime)
    return () => player.removeEventListener('timeupdate', onTime)
  }, [asset.durationMs])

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

  useShortcut(' ', () => {
    const player = video.current
    if (!player) return
    if (player.paused) void player.play().catch(() => {})
    else player.pause()
  }, asset.mediaType === 'VIDEO', asset.id)

  if (isBookmark(asset)) {
    return <div className="detail-stage-wrap"><ExternalReference asset={asset} /></div>
  }
  if (asset.mediaType === 'IMAGE') {
    return (
      <div className="detail-stage-wrap">
        <img className="ref-media" src={imgFallback ? path('thumb_640') : path('original')}
          onError={() => setImgFallback(true)} alt={asset.title ?? asset.code} />
      </div>
    )
  }
  if (asset.mediaType === 'UI_MOTION' && asset.motionKind && asset.motionKind !== 'RECORDING') {
    return (
      <div className="detail-stage-wrap">
        <MotionSandbox className="ref-motion" mode="immediate" motionKind={asset.motionKind} motionCode={asset.motionCode}
          motionIdea={asset.motionIdea} motionParams={asset.motionParams} paused={paused} reducedMotion={reducedMotion}
          sandboxOrigin={import.meta.env.VITE_SANDBOX_ORIGIN ?? null} />
      </div>
    )
  }

  const totalMs = asset.durationMs ?? Math.max(0, ...timeRanges.map(r => r.annotation.endMs ?? 0))
  return (
    <div className="detail-stage-wrap">
      {segment?.startMs != null && segment.endMs != null && (
        <span className="detail-loop-pill">{t('loop')} {fmtClock(segment.startMs)}–{fmtClock(segment.endMs)}</span>
      )}
      <video ref={video} className="ref-media" muted controls playsInline preload="metadata"
        aria-label={asset.title ?? asset.code} poster={path('poster')} src={path('original')} />
      {totalMs > 0 && timeRanges.length > 0 && (
        <div className="detail-timeline">
          <div className="detail-tl-track" onClick={event => {
            const player = video.current
            if (!player || (event.target as Element).closest('button')) return
            const rect = event.currentTarget.getBoundingClientRect()
            const frac = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
            const dur = player.duration || totalMs / 1000
            onSelectSegment(undefined)
            player.currentTime = frac * dur
          }}>
            {timeRanges.map(row => {
              const s = row.annotation.startMs ?? 0
              const e = row.annotation.endMs ?? s
              const left = (s / totalMs) * 100
              const width = Math.max(2, ((e - s) / totalMs) * 100)
              const label = locale === 'en' ? row.technique.nameEn : row.technique.nameZh
              return (
                <button type="button" key={row.annotation.id} className="detail-tl-seg"
                  data-active={segment?.id === row.annotation.id}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  title={`${label} (${fmtClock(s)}–${fmtClock(e)})`}
                  aria-label={`${label} ${fmtClock(s)}–${fmtClock(e)}`}
                  onClick={() => onSelectSegment(row)} />
              )
            })}
            <span className="detail-tl-ph" style={{ left: `${playheadPct}%` }} aria-hidden="true" />
          </div>
          <div className="detail-tl-ticks">
            <span>0.0s</span>
            <span>{fmtClock(totalMs / 2)}</span>
            <span>{fmtClock(totalMs)}</span>
          </div>
        </div>
      )}
    </div>
  )
}

function DetailContent({ detail, userId, select, archived }: {
  detail: AssetDetail
  userId?: string | undefined
  select: (id: string) => void
  archived: (tombstone: AssetTombstoneDto) => void
}) {
  const { asset, capabilities, annotationsWithTechniques: annotations } = detail
  const { locale, t } = useCopy()
  const { feedback, notify } = useCopyAction()
  const [confirm, setConfirm] = useState(false)
  const [citations, setCitations] = useState(detail.citations)
  const [target, setTarget] = useState<PromptTarget>(asset.mediaType === 'VIDEO' ? 'VIDEO_GEN'
    : asset.mediaType === 'IMAGE' ? 'IMAGE_GEN' : 'CODE_AGENT')
  const [purpose, setPurpose] = useState(t('defaultPurpose'))
  const [editedPrompt, setEditedPrompt] = useState<string | null>(null)

  const timeRanges = annotations.filter(row => row.annotation.scopeType === 'TIME_RANGE'
    && row.annotation.startMs != null && row.annotation.endMs != null)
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

  const activeSegLabel = segment?.startMs != null && segment.endMs != null
    ? `${fmtClock(segment.startMs)}–${fmtClock(segment.endMs)}` : undefined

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

  useShortcut('b', toggleBasket, capabilities.canExportPrompt && !confirm, asset.id)

  function refreshCitations() {
    void referenceApi<CitationDto[]>('assets/' + asset.id + '/citations').then(setCitations).catch(() => notify(t('error')))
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

  return (
    <div className="detail-split">
      <div className="detail-main">
        <AssetMedia asset={asset} segment={segment} timeRanges={timeRanges} onSelectSegment={selectSegment} />

        {asset.whySaved && (
          <section>
            <h3>{t('why')}</h3>
            <blockquote className="detail-why">{asset.whySaved}</blockquote>
          </section>
        )}

        {annotations.length > 0 && (
          <section>
            <h3>{t('annotations')}</h3>
            <div className="ref-row">
              {timeRanges.length > 0 && (
                <Button size="sm" aria-pressed={!segment} onClick={() => selectSegment(undefined)}>{t('whole')}</Button>
              )}
              {annotations.map(row => {
                const { annotation, technique } = row
                const name = locale === 'en' ? technique.nameEn : technique.nameZh
                return annotation.startMs != null && annotation.endMs != null ? (
                  <Button size="sm" key={annotation.id} aria-pressed={segment?.id === annotation.id}
                    onClick={() => selectSegment(row)}>
                    {name} · {fmtClock(annotation.startMs)}–{fmtClock(annotation.endMs)}
                  </Button>
                ) : (
                  <span key={annotation.id} className="ref-space-pill">{technique.code} · {name}</span>
                )
              })}
            </div>
          </section>
        )}

        {motionEntries.length > 0 && (
          <section>
            <h3>{t('motionSpecs')}</h3>
            <table className="detail-params">
              <tbody>
                {motionEntries.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
              </tbody>
            </table>
          </section>
        )}

        <section>
          <h3>{t('metaTitle')}</h3>
          <dl className="detail-kv">
            <dt>{t('metaCreated')}</dt>
            <dd><time dateTime={asset.createdAt}>{new Date(asset.createdAt).toLocaleString(locale)}</time></dd>
            {(asset.sourceUrl || asset.sourceDomain) && (
              <>
                <dt>{t('metaSource')}</dt>
                <dd>
                  {asset.sourceUrl && validLink(asset.sourceUrl)
                    ? <a href={asset.sourceUrl} target="_blank" rel="noopener noreferrer">{asset.sourceDomain || asset.sourceUrl}</a>
                    : asset.sourceDomain}
                </dd>
              </>
            )}
            {asset.licenseInfo && (
              <>
                <dt>{t('metaLicense')}</dt>
                <dd>{asset.licenseInfo}</dd>
              </>
            )}
            {(asset.useTags.length > 0 || asset.styleTags.length > 0) && (
              <>
                <dt>{t('metaTags')}</dt>
                <dd>
                  {[...new Set([...asset.useTags, ...asset.styleTags])].map(tag => (
                    <span key={tag} className="ref-space-pill">{formatFacetTag(tag, locale)}</span>
                  ))}
                </dd>
              </>
            )}
            {asset.dominantColors.length > 0 && (
              <>
                <dt>{t('metaColors')}</dt>
                <dd>
                  {[...new Set(asset.dominantColors)].map(hex => (
                    <span key={hex} className="detail-swatch" style={{ background: hex }} title={hex} />
                  ))}
                </dd>
              </>
            )}
            <dt>{t('metaCites')}</dt>
            <dd>{asset.citationCount}</dd>
          </dl>
        </section>

        <section>
          <h3>{t('clips')}</h3>
          {detail.sameTechniqueClips.length === 0 ? <p className="ref-heading-sub">{t('none')}</p> : (
            <div className="detail-clips">
              {detail.sameTechniqueClips.map((clip, index) => (
                <button type="button" className="detail-clip-card" key={clip.id + index} onClick={() => select(clip.id)}>
                  <div className="detail-clip-thumb">
                    {clip.mediaType === 'UI_MOTION' ? (
                      <div className="detail-clip-motion" aria-hidden="true">
                        <Sparkles />
                        <span>{clip.code}</span>
                      </div>
                    ) : (
                      <AssetPreview id={clip.id}>{other =>
                        isBookmark(other) || other.processState !== 'READY'
                          ? <span className="detail-clip-motion"><Link />{other.sourceDomain || other.code}</span>
                          : <img src={`/media/${encodeURIComponent(other.id)}/thumb_480/${other.currentVersion}`}
                              alt={other.title || other.code} loading="lazy" />}</AssetPreview>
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
          )}
        </section>

        <section>
          <h3>{t('history')}</h3>
          {!citations.length ? <p className="ref-heading-sub">{t('none')}</p> : (
            <div>
              {citations.map(c => (
                <div key={c.id} className="ref-line">
                  <div className="ref-row">
                    <span className={c.grantId ? 'ref-cite-badge ref-cite-agent' : 'ref-cite-badge'}>
                      {c.grantId ? <><Bot style={{ width: 12, height: 12, display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{t('mcpAgent')}</>
                        : userId && c.userId === userId ? t('you') : t('teamMember')}
                    </span>
                    <span>{t(c.source)}{c.target ? ` → ${t(c.target)}` : ''}</span>
                  </div>
                  <time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleString(locale)}</time>
                </div>
              ))}
            </div>
          )}
        </section>

        {capabilities.canArchive && (
          <div>
            <Button variant="danger" size="sm" onClick={() => setConfirm(true)}><Archive />{t('archive')}</Button>
          </div>
        )}
      </div>

      <aside className="detail-side">
        <div className="detail-side-scroll">
          {capabilities.canExportPrompt ? (
            <>
              <ConflictWarnings warnings={preview?.result?.warnings ?? []}
                inspiration={asset.licenseType === 'EXTERNAL_INSPIRATION'} />
              <DimensionFields item={item} scopedDomains={allAnnotatedDomains}
                onChange={next => { setEditedPrompt(null); setItem(next) }} />
              <div className="ref-form">
                <TargetField value={target} onChange={next => { setEditedPrompt(null); setTarget(next) }} />
                <div>
                  <label className="field">{t('purpose')}
                    <input className="input" value={purpose} required
                      onChange={e => { setEditedPrompt(null); setPurpose(e.target.value) }} />
                  </label>
                  <div className="ref-preset-row">
                    {(['presetOpening', 'presetHero', 'presetMotion'] as const).map(key => (
                      <button type="button" key={key} className="ref-preset"
                        onClick={() => { setEditedPrompt(null); setPurpose(t(key)) }}>{t(key)}</button>
                    ))}
                  </div>
                </div>
              </div>
              <section className="ref-editor">
                <div className="ref-row ref-split">
                  <h3>{t('editPrompt')}</h3>
                  {editedPrompt !== null && (
                    <Button size="sm" variant="ghost" onClick={() => setEditedPrompt(null)}>
                      <RotateCcw />{t('resetAuto')}
                    </Button>
                  )}
                </div>
                <Textarea className="ref-textarea" aria-label={t('editPrompt')}
                  value={!enabled ? t('purposeRequired') : preview?.error ? t('unavailable')
                    : displayPrompt || t('compiling')}
                  readOnly={!enabled || !!preview?.error}
                  onChange={event => setEditedPrompt(event.target.value)} />
              </section>
            </>
          ) : (
            <p className="ref-empty" role="status">{t('blocked')}</p>
          )}
        </div>
        {capabilities.canExportPrompt && (
          <div className="detail-side-foot">
            <QuickCopyButton assetId={asset.id} request={request}
              overrideText={editedPrompt ?? undefined} disabled={!enabled} onCited={refreshCitations} />
            <Button aria-keyshortcuts="B" aria-pressed={inBasket}
              {...(inBasket && { className: 'saved-btn' })} onClick={toggleBasket}>
              {inBasket ? <Check /> : <ShoppingBasket />}
              {inBasket ? t('inBasket') : t('add')} <kbd>B</kbd>
            </Button>
          </div>
        )}
      </aside>

      {confirm && <ArchiveConfirmation asset={asset} onClose={() => setConfirm(false)} archived={archived} />}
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
