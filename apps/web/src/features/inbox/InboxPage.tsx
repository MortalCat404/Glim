import type { AnnotationDto, AssetDto, DomainDto, Locale, TechniqueDto, UpdateAssetRequest } from '@glim/contracts'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowRight, Check, Clock, Code2, ExternalLink, FileText, Inbox, Link2, Plus, RefreshCw, RotateCw,
  Sparkles, Users,
} from 'lucide-react'
import { useContext, useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react'
import { MotionSandbox, type SandboxCaptureFn } from '../../components/sandbox/index.js'
import { Button } from '../../components/ui/Button.js'
import { Input } from '../../components/ui/Input.js'
import { LicenseBadge, LicenseSelect } from '../../components/ui/LicenseBadge.js'
import { PageHeader, PageShell } from '../../components/ui/PageShell.js'
import { Select } from '../../components/ui/Select.js'
import { useLocale } from '../../i18n/locale.js'
import { AppShellContext } from '../../layouts/AppShell.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { readPreference, savePreference } from '../../lib/preferences.js'
import { canManageCover, captureApi } from '../capture/api.js'
import { CoverPicker } from '../capture/CoverPicker.js'
import { ignoredKey, validLink } from '../capture/shortcuts.js'
import { ExternalReference, isBookmark } from '../detail/AssetPreview.js'
import { formatFacetTag, parseFacetTags } from '../search/copy.js'
import { AnnotationTimeline, type DraftTimeRange } from './AnnotationTimeline.js'
import { inboxApi, type InboxItem } from './api.js'
import { useInboxCopy } from './copy.js'
import { inboxStep, media, preloadNeighbors } from './navigation.js'
import './inbox.css'

const DAY_MS = 86_400_000

function ageDays(iso: string): number {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return 0
  return Math.max(0, Math.floor((Date.now() - ts) / DAY_MS))
}

function isProcessing(asset: Pick<AssetDto, 'processState' | 'sha256' | 'mediaType' | 'motionKind' | 'motionIdea'>): boolean {
  if (asset.processState === 'FAILED' || asset.processState === 'READY') return false
  if (asset.mediaType === 'UI_MOTION' && (asset.motionKind === 'CODE' || asset.motionIdea)) return false
  return Boolean(asset.sha256) || asset.processState === 'PENDING' || asset.processState === 'PROCESSING'
}

interface PreviewProps {
  asset: InboxItem
  video: RefObject<HTMLVideoElement | null>
  busy: boolean
  retry: () => void
  onTimeUpdate?: (ms: number) => void
  sandboxCaptureRef?: MutableRefObject<SandboxCaptureFn | null> | undefined
}

export function InboxPreview({ asset, video, busy, retry, onTimeUpdate, sandboxCaptureRef }: PreviewProps) {
  const t = useInboxCopy()
  const failed = asset.processState === 'FAILED'
  const processing = !failed && !isBookmark(asset) && isProcessing(asset)
  const idea = asset.motionIdea
  const safeUrl = asset.sourceUrl && validLink(asset.sourceUrl) ? asset.sourceUrl : null

  if (failed) {
    return (
      <div className="inbox-preview">
        <div className="inbox-failed-card" role="alert">
          <div className="inbox-failed-inner">
            <span className="inbox-failed-icon" aria-hidden="true"><AlertTriangle /></span>
            <h3>{t.failedTitle}</h3>
            <p className="inbox-failed-reason">{asset.processError || t.failed}</p>
            <p className="inbox-failed-note">{t.failedPreserved}</p>
            <div className="inbox-failed-actions">
              <Button variant="primary" size="sm" disabled={busy} onClick={retry}>
                <RotateCw />{t.retry}
              </Button>
              {safeUrl && (
                <a className="btn secondary sm" href={safeUrl} target="_blank" rel="noopener noreferrer"
                  referrerPolicy="no-referrer">
                  <ExternalLink />{t.openSource}
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (processing) {
    return (
      <div className="inbox-preview">
        <div className="inbox-skel inbox-skel-stage" role="status" aria-label={t.processing} />
        <div className="inbox-proc-row">
          <span>{t.processing}</span>
          <span className="inbox-chip-skel" aria-hidden="true" />
          <span className="inbox-chip-skel" aria-hidden="true" />
        </div>
      </div>
    )
  }

  if (idea) {
    return (
      <div className="inbox-preview">
        {asset.thumbHash && (
          <img className="inbox-idea-cover" alt={asset.title ?? asset.code} src={media(asset, 'poster')} />
        )}
        <dl className="idea-storyboard">
          <div><dt>{t.ideaTrigger}</dt><dd>{idea.trigger}</dd></div>
          <span className="idea-arrow" aria-hidden="true">→</span>
          <div><dt>{t.ideaChange}</dt><dd>{idea.change}</dd></div>
          <span className="idea-arrow" aria-hidden="true">→</span>
          <div><dt>{t.ideaEnd}</dt><dd>{idea.endState}</dd></div>
        </dl>
      </div>
    )
  }

  return (
    <div className="inbox-preview">
      <div className="inbox-viewer">
        {isBookmark(asset) ? <ExternalReference asset={asset} /> :
          asset.mediaType === 'UI_MOTION' && asset.motionKind === 'CODE' && asset.motionCode ?
            <MotionSandbox className="inbox-motion" mode="viewport" motionKind="CODE"
              motionCode={asset.motionCode} motionParams={asset.motionParams}
              captureRef={sandboxCaptureRef}
              sandboxOrigin={import.meta.env.VITE_SANDBOX_ORIGIN ?? null} /> :
          !asset.sha256 && !asset.thumbHash ? <strong className="inbox-viewer-fallback">{asset.sourceDomain || asset.code}</strong> :
          asset.mediaType === 'IMAGE' ? <img alt={asset.title ?? asset.code} src={media(asset, 'thumb_480')} /> :
          <video controls ref={video} playsInline preload="metadata" poster={media(asset, 'poster')}
            src={media(asset, 'original')}
            onTimeUpdate={event => onTimeUpdate?.(Math.round(event.currentTarget.currentTime * 1000))} />}
      </div>
    </div>
  )
}

interface Edits {
  title: string
  whySaved: string
  useTags: string
  styleTags: string
  licenseType: AssetDto['licenseType']
  targetSpace: 'PERSONAL_DRAFT' | 'TEAM_PUBLIC'
}

function fields(asset: AssetDto, locale: Locale): Edits {
  const tags = (values: string[]) => values.map(value => formatFacetTag(value, locale)).join(', ')
  return {
    title: asset.title ?? '',
    whySaved: asset.whySaved ?? '',
    useTags: tags(asset.useTags),
    styleTags: tags(asset.styleTags),
    licenseType: asset.licenseType,
    targetSpace: asset.spaceType === 'PERSONAL_DRAFT' ? 'PERSONAL_DRAFT' : 'TEAM_PUBLIC',
  }
}

export function changes(asset: AssetDto, draft: Omit<Edits, 'targetSpace'>, locale: Locale): UpdateAssetRequest {
  const original = fields(asset, locale)
  return {
    ...(draft.title !== original.title && { title: draft.title.trim() || null }),
    ...(draft.whySaved !== original.whySaved && { whySaved: draft.whySaved.trim() || null }),
    ...(draft.licenseType !== original.licenseType && { licenseType: draft.licenseType }),
    ...(draft.styleTags !== original.styleTags && { styleTags: parseFacetTags(draft.styleTags) }),
    ...(draft.useTags !== original.useTags && { useTags: parseFacetTags(draft.useTags) }),
  }
}

export function withAnnotations(item: InboxItem, notes: AnnotationDto[]): InboxItem {
  const credit = (list: AnnotationDto[]) => list.some(n => n.state === 'CONFIRMED') ? 30 : 0
  return { ...item, annotations: notes, completeness: item.completeness - credit(item.annotations) + credit(notes) }
}

export function InboxSaveButton({ hasNext, busy, onClick }: { hasNext: boolean; busy: boolean; onClick: () => void }) {
  const t = useInboxCopy()
  return (
    <Button variant="primary" disabled={busy} onClick={onClick}>
      <Check />
      {hasNext ? <>{t.save}<ArrowRight /></> : t.saveChanges}
      <kbd>⌘↵</kbd>
    </Button>
  )
}

function QueueThumb({ entry }: { entry: InboxItem }) {
  if (entry.processState === 'FAILED') {
    return <span className="ibox-th-state fail" aria-hidden="true"><AlertTriangle /></span>
  }
  if (!isBookmark(entry) && isProcessing(entry)) {
    return <span className="inbox-skel ibox-th-skel" aria-hidden="true" />
  }
  if (entry.thumbHash) {
    return <img loading="lazy" decoding="async" alt="" src={media(entry, 'thumb_480')} />
  }
  if (entry.motionIdea && !entry.motionCode) {
    return <span className="ibox-th-state" aria-hidden="true"><FileText /></span>
  }
  if (entry.mediaType === 'UI_MOTION' && entry.motionCode) {
    return <span className="ibox-th-state motion" aria-hidden="true"><Code2 /></span>
  }
  if (isBookmark(entry) || !entry.sha256) {
    return <span className="ibox-th-state" aria-hidden="true"><Link2 /></span>
  }
  return (
    <img
      loading="lazy"
      decoding="async"
      alt=""
      src={media(entry, entry.mediaType === 'IMAGE' ? 'thumb_480' : 'poster')}
    />
  )
}

export function InboxPage() {
  const { locale } = useLocale()
  const t = useInboxCopy()
  const shell = useContext(AppShellContext)
  const queryClient = useQueryClient()
  const [items, setItems] = useState<InboxItem[]>([])
  const [index, select] = useState(0)
  const [cursor, setCursor] = useState<string | null>(null)
  const [team, setTeam] = useState(false)
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<'error' | 'saved' | 'published'>()
  const [coverPendingId, setCoverPendingId] = useState<string | null>(null)
  const [capturingCover, setCapturingCover] = useState(false)
  const sandboxCaptureRef = useRef<SandboxCaptureFn | null>(null)
  const [edits, setEdits] = useState<Record<string, Edits>>({})
  const [techniques, setTechniques] = useState<TechniqueDto[]>([])
  const [domains, setDomains] = useState<DomainDto[]>([])
  const [currentTimeMs, setCurrentTimeMs] = useState(0)
  const [draftRange, setDraftRange] = useState<DraftTimeRange | null>(null)
  const [weeklyMuted, setWeeklyMuted] = useState(() => readPreference('glim.inbox.weeklyMuted') === 'true')
  const video = useRef<HTMLVideoElement>(null)
  const inMarkRef = useRef<number | null>(null)
  const item = items[index]
  const currentDraft = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    currentDraft.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    setCurrentTimeMs(0)
    setDraftRange(null)
    inMarkRef.current = null
  }, [item?.id])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setFeedback(undefined)
    setItems([])
    setCursor(null)
    select(0)
    void inboxApi.list({ includeIncompleteTeam: team }, signal).then(page => {
      if (signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor)
    }).catch(() => { if (!signal.aborted) setFeedback('error') })
      .finally(() => { if (!signal.aborted) setLoading(false) })
    void inboxApi.taxonomy(signal).then(snapshot => {
      if (signal.aborted) return
      setDomains(snapshot.domains)
      setTechniques(snapshot.techniques)
    }).catch(() => {
      if (!signal.aborted) {
        setDomains([])
        setTechniques([])
      }
    })
    return () => controller.abort()
  }, [team, reload])

  useEffect(() => preloadNeighbors(items, index), [items, index])
  useEffect(() => playbackCoordinator.subscribe(() => {
    if (playbackCoordinator.getSnapshot().detailOwnerId) video.current?.pause()
  }), [])

  async function run(operation: () => Promise<void>) {
    if (busy) return false
    setBusy(true)
    setFeedback(undefined)
    try {
      await operation()
      return true
    } catch {
      setFeedback('error')
      return false
    } finally { setBusy(false) }
  }

  async function nextPage() {
    if (!cursor) return
    const page = await inboxApi.list({ cursor, includeIncompleteTeam: team })
    setCursor(page.nextCursor)
    setItems(previous => [...previous, ...page.items])
    if (page.items.length) select(items.length)
  }

  function move(step: number) {
    if (busy || loading) return
    const next = index + step
    if (next === items.length && cursor) void run(nextPage)
    else if (next >= 0 && next < items.length) {
      setFeedback(undefined)
      select(next)
    }
  }

  function skipToNext() {
    if (busy || loading || items.length === 0) return
    if (index + 1 < items.length) {
      setFeedback(undefined)
      select(index + 1)
    } else if (cursor) {
      void run(nextPage)
    } else if (items.length > 1) {
      setFeedback(undefined)
      select(0)
    }
  }

  function muteWeekly() {
    setWeeklyMuted(true)
    savePreference('glim.inbox.weeklyMuted', 'true')
  }

  const draft = item ? (edits[item.id] ?? fields(item, locale)) : null
  const publishOnSave = Boolean(item && draft && item.spaceType === 'PERSONAL_DRAFT' && draft.targetSpace === 'TEAM_PUBLIC')

  async function save(publish: boolean) {
    if (!item || !draft) return
    const patch = changes(item, draft, locale)
    if (Object.keys(patch).length) {
      const saved = await inboxApi.update(item.id, patch)
      setItems(prev => prev.map(row => row.id === item.id ? { ...item, ...saved } : row))
    }
    setEdits(prev => {
      const next = { ...prev }
      delete next[item.id]
      return next
    })
    if (publish) {
      await inboxApi.publish(item.id)
      setItems(prev => prev.filter(row => row.id !== item.id))
      select(Math.max(0, Math.min(index, items.length - 2)))
      if (items.length === 1 && cursor) setReload(n => n + 1)
      void queryClient.invalidateQueries({ queryKey: ['inbox', 'sidebar-count'] })
      setFeedback('published')
    } else {
      if (index + 1 < items.length) select(index + 1)
      else if (cursor) await nextPage()
      setFeedback('saved')
    }
  }

  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (playbackCoordinator.getSnapshot().detailOwnerId) return
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && item) {
        event.preventDefault()
        void run(() => save(publishOnSave))
        return
      }
      if (!ignoredKey(event) && item && item.mediaType === 'VIDEO') {
        const lower = event.key.toLowerCase()
        if (lower === 'i' || lower === 'o') {
          event.preventDefault()
          const nowMs = Math.round((video.current?.currentTime ?? currentTimeMs / 1000) * 1000)
          const maxMs = item.durationMs ?? Math.max(nowMs + 1000, 1000)
          if (lower === 'i') {
            inMarkRef.current = nowMs
            const endMs = Math.min(maxMs, Math.max(nowMs + 1000, draftRange?.endMs ?? nowMs + 2000))
            if (endMs > nowMs) setDraftRange({ startMs: nowMs, endMs })
          } else {
            const startMs = inMarkRef.current ?? Math.max(0, nowMs - 2000)
            const lo = Math.min(startMs, nowMs)
            const hi = Math.max(startMs, nowMs, lo + 500)
            setDraftRange({ startMs: lo, endMs: Math.min(maxMs, hi) })
          }
          return
        }
      }
      const step = inboxStep(event)
      if (!step) return
      event.preventDefault()
      move(step)
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })

  function replace(updated: AssetDto | InboxItem) {
    setItems(prev => prev.map(row => row.id === updated.id ? { ...row, ...updated } : row))
  }

  useEffect(() => {
    if (!coverPendingId) return
    let active = true
    const controller = new AbortController()
    const delays = [450, 900, 1600, 2600]
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = (attempt: number) => {
      timer = setTimeout(async () => {
        if (!active) return
        try {
          const fresh = await captureApi.existing(coverPendingId, controller.signal)
          if (!active) return
          if (fresh.thumbHash) {
            replace(fresh)
            setCoverPendingId(null)
            void queryClient.invalidateQueries({ queryKey: ['search'] })
            void queryClient.invalidateQueries({ queryKey: ['discover'] })
            return
          }
        } catch { /* ignore transient poll failure */ }
        if (attempt + 1 < delays.length) poll(attempt + 1)
        else if (active) setCoverPendingId(null)
      }, delays[attempt])
    }
    poll(0)
    return () => { active = false; controller.abort(); if (timer) clearTimeout(timer) }
  }, [coverPendingId, queryClient])

  const hasNext = index + 1 < items.length || !!cursor
  const staleCount = items.filter(entry => ageDays(entry.createdAt) >= 7).length

  const header = (
    <PageHeader
      title={t.inbox}
      description={(!loading || items.length > 0)
        ? <span className="inbox-count-pill">{t.toReview(items.length, Boolean(cursor))}</span>
        : undefined}
      actions={
        <>
          <label className="inbox-check">
            <input type="checkbox" checked={team} disabled={busy} onChange={e => setTeam(e.target.checked)} />
            {t.include}
          </label>
          <Button variant="ghost" size="icon" aria-label={t.refresh} disabled={loading || busy}
            onClick={() => setReload(n => n + 1)}>
            <RefreshCw />
          </Button>
          <span className="inbox-shortcuts" aria-hidden="true">
            <kbd>J</kbd><kbd>K</kbd> {t.shortcutSwitch}
            <kbd>I</kbd><kbd>O</kbd> {t.shortcutInOut}
            <kbd>⌘</kbd><kbd>↵</kbd> {t.shortcutSave}
          </span>
        </>
      }
    />
  )

  if (!item || !draft) {
    return (
      <PageShell className="inbox-page">
        {header}
        <div className="empty-state inbox-empty-card">
          <div className="empty-symbol"><Inbox /></div>
          {feedback === 'error' ? (
            <>
              <p role="alert">{t.error}</p>
              <Button size="sm" onClick={() => setReload(n => n + 1)}>{t.retry}</Button>
            </>
          ) : loading ? (
            <p role="status">{t.loading}</p>
          ) : (
            <>
              <h2>{t.emptyTitle}</h2>
              <p role="status">{t.empty}</p>
              {shell && (
                <Button variant="primary" size="sm" onClick={() => shell.openCapture('media')}>
                  <Plus />{t.captureNow}
                </Button>
              )}
            </>
          )}
        </div>
      </PageShell>
    )
  }

  function edit(patch: Partial<Edits>) {
    setFeedback(undefined)
    setEdits(prev => ({ ...prev, [item!.id]: { ...draft!, ...patch } }))
  }

  const mediaLabel = item.mediaType === 'VIDEO' ? t.mediaVideo
    : item.mediaType === 'IMAGE' ? t.mediaImage : t.mediaMotion
  const safeSourceUrl = item.sourceUrl && validLink(item.sourceUrl) ? item.sourceUrl : null
  const sourceText = item.sourceDomain || (safeSourceUrl ? safeSourceUrl.replace(/^https?:\/\//, '') : '')
  const showAnnotations = (item.processState !== 'FAILED' && (!isProcessing(item) || isBookmark(item)))
    || item.annotations.length > 0

  const hints: string[] = []
  if (!draft.title.trim()) hints.push(t.hintTitle)
  if (!draft.whySaved.trim()) hints.push(t.hintWhy)
  if (!item.annotations.some(n => n.state === 'CONFIRMED')) hints.push(t.hintTag)
  if (item.annotations.some(n => n.state === 'AI')) hints.push(t.hintAi)

  return (
    <PageShell className="inbox-page" aria-busy={busy}>
      {header}

      {staleCount > 0 && !weeklyMuted && (
        <div className="inbox-note-warn" role="note">
          <Clock aria-hidden="true" />
          <div className="inbox-note-body">{t.staleBanner(staleCount)}</div>
          <Button variant="ghost" size="sm" onClick={muteWeekly}>{t.muteWeekly}</Button>
        </div>
      )}

      <div className="inbox-layout">
        <nav className="ibox-list" aria-label={t.queue}>
          {items.map((entry, position) => {
            const selected = entry.id === item.id
            const entryFailed = entry.processState === 'FAILED'
            const entryProc = !entryFailed && !isBookmark(entry) && isProcessing(entry)
            const aiPending = entry.annotations.filter(n => n.state === 'AI').length
            const days = ageDays(entry.createdAt)
            const displayTitle = entry.title
              || (entryProc ? `${t.processingTitlePrefix}${entry.sourceDomain || entry.code}` : null)
              || entry.sourceDomain || entry.whySaved || entry.code
            return (
              <button
                key={entry.id}
                type="button"
                ref={selected ? currentDraft : undefined}
                className={selected ? 'ibox-item sel' : 'ibox-item'}
                aria-current={selected ? 'true' : undefined}
                disabled={busy}
                onClick={() => move(position - index)}
              >
                <span className="ibox-th"><QueueThumb entry={entry} /></span>
                <span className="ibox-meta">
                  <span className="ibox-nm">{displayTitle}</span>
                  <span className="ibox-state-row">
                    {entryProc ? (
                      <span className="inbox-state-tag"><Sparkles aria-hidden="true" />{t.processingShort}</span>
                    ) : entryFailed ? (
                      <span className="inbox-state-tag fail"><AlertTriangle aria-hidden="true" />{t.failedShort}</span>
                    ) : aiPending > 0 ? (
                      <span className="inbox-state-tag">{t.pendingAi(aiPending)}</span>
                    ) : (
                      <span className="inbox-state-tag">{t.readyArchive}</span>
                    )}
                    {days >= 7 && <span className="inbox-state-tag">· {t.staleDays(days)}</span>}
                  </span>
                  <span className="inbox-cbar" aria-hidden="true">
                    <i style={{ transform: `scaleX(${Math.max(0, Math.min(100, entry.completeness)) / 100})` }} />
                  </span>
                </span>
              </button>
            )
          })}
          {cursor && (
            <Button variant="secondary" size="sm" className="ibox-load-more" disabled={busy}
              onClick={() => void run(nextPage)}>
              {t.loadMore}
            </Button>
          )}
        </nav>

        <article className="inbox-editor-card">
          <div className="editor-head">
            <span className="editor-code">#{item.code}</span>
            <LicenseBadge license={draft.licenseType} />
            <span className="editor-src">
              {mediaLabel}
              {sourceText && (
                <>
                  {' · '}
                  {safeSourceUrl ? (
                    <a href={safeSourceUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                      {sourceText}
                    </a>
                  ) : sourceText}
                </>
              )}
            </span>
            <span className="editor-comp">
              <span>{t.complete} {item.completeness}%</span>
              <span className="inbox-cbar editor-cbar" role="progressbar" aria-label={t.complete}
                aria-valuenow={item.completeness} aria-valuemin={0} aria-valuemax={100}>
                <i style={{ transform: `scaleX(${Math.max(0, Math.min(100, item.completeness)) / 100})` }} />
              </span>
            </span>
          </div>

          <InboxPreview
            key={`preview-${item.id}`}
            asset={item}
            video={video}
            busy={busy}
            sandboxCaptureRef={sandboxCaptureRef}
            onTimeUpdate={setCurrentTimeMs}
            retry={() => void run(async () => {
              await inboxApi.retry(item.id)
              replace({ ...item, processState: 'PENDING', processError: null })
            })}
          />

          {canManageCover(item) && (
            <CoverPicker
              compact
              existingUrl={item.thumbHash ? media(item, 'thumb_480') : null}
              disabled={busy}
              processing={coverPendingId === item.id}
              capturing={capturingCover}
              onCaptureFrame={item.mediaType === 'UI_MOTION' && item.motionKind === 'CODE' ? () => {
                if (capturingCover || busy) return
                setCapturingCover(true)
                void run(async () => {
                  const captured = await sandboxCaptureRef.current?.()
                  if (!captured) return
                  const updated = await captureApi.uploadAndSetCover(item.id, captured)
                  replace(updated)
                  setCoverPendingId(updated.thumbHash ? null : item.id)
                  void queryClient.invalidateQueries({ queryKey: ['search'] })
                  void queryClient.invalidateQueries({ queryKey: ['discover'] })
                }).finally(() => setCapturingCover(false))
              } : undefined}
              onChangeFile={next => {
                if (!next) return
                void run(async () => {
                  const updated = await captureApi.uploadAndSetCover(item.id, next)
                  replace(updated)
                  setCoverPendingId(updated.thumbHash ? null : item.id)
                  void queryClient.invalidateQueries({ queryKey: ['search'] })
                  void queryClient.invalidateQueries({ queryKey: ['discover'] })
                })
              }}
              onRemoveExisting={() => void run(async () => {
                const updated = await captureApi.removeCover(item.id)
                replace(updated)
                setCoverPendingId(null)
                void queryClient.invalidateQueries({ queryKey: ['search'] })
                void queryClient.invalidateQueries({ queryKey: ['discover'] })
              })}
            />
          )}

          {showAnnotations && (
            <AnnotationTimeline
              key={`annotations-${item.id}`}
              asset={item}
              techniques={techniques}
              domains={domains}
              currentTimeMs={currentTimeMs}
              draftRange={draftRange}
              onDraftRangeChange={setDraftRange}
              disabled={busy}
              onSeek={ms => {
                setCurrentTimeMs(ms)
                if (video.current) video.current.currentTime = ms / 1000
              }}
              onAdd={input => run(async () => {
                const added = await inboxApi.add(item.id, input)
                replace(withAnnotations(item, [...item.annotations, added]))
              })}
              onEdit={(note, patch) => run(async () => {
                const updated = await inboxApi.updateAnnotation(item.id, note.id, patch)
                replace(withAnnotations(item, item.annotations.map(n => n.id === note.id ? updated : n)))
              })}
              onDelete={note => run(async () => {
                await inboxApi.deleteAnnotation(item.id, note.id)
                replace(withAnnotations(item, item.annotations.filter(n => n.id !== note.id)))
              })}
              onConfirm={note => void run(async () => {
                const confirmed = await inboxApi.confirm(item.id, note.id)
                replace(withAnnotations(item, item.annotations.map(n => n.id === note.id ? confirmed : n)))
              })}
              onReject={note => void run(async () => {
                await inboxApi.reject(item.id, note.id)
                replace(withAnnotations(item, item.annotations.filter(n => n.id !== note.id)))
              })}
            />
          )}

          <div className="inbox-form-grid">
            <label className="field">
              <span>{t.title}</span>
              <Input value={draft.title} placeholder={t.titleHint} disabled={busy}
                onChange={e => edit({ title: e.target.value })} />
            </label>
            <label className="field">
              <span>{t.why}<small className="inbox-field-opt">{t.whyOptional}</small></span>
              <Input value={draft.whySaved} placeholder={t.whyHint} disabled={busy}
                onChange={e => edit({ whySaved: e.target.value })} />
            </label>
            <LicenseSelect value={draft.licenseType} onChange={licenseType => edit({ licenseType })} disabled={busy} />
            <label className="field">
              <span>{t.space}</span>
              <Select
                name="spaceType"
                value={draft.targetSpace}
                disabled={busy || item.spaceType !== 'PERSONAL_DRAFT'}
                onChange={e => edit({ targetSpace: e.target.value === 'TEAM_PUBLIC' ? 'TEAM_PUBLIC' : 'PERSONAL_DRAFT' })}
              >
                {item.spaceType === 'PERSONAL_DRAFT' && <option value="PERSONAL_DRAFT">{t.draft}</option>}
                <option value="TEAM_PUBLIC">{item.spaceType === 'PERSONAL_DRAFT' ? t.teamOnSave : t.team}</option>
              </Select>
            </label>
            <label className="field">
              <span>{t.useTags}</span>
              <Input value={draft.useTags} placeholder={t.useTagsHint} disabled={busy}
                onChange={e => edit({ useTags: e.target.value })} />
            </label>
            <label className="field">
              <span>{t.styleTags}</span>
              <Input value={draft.styleTags} placeholder={t.styleTagsHint} disabled={busy}
                onChange={e => edit({ styleTags: e.target.value })} />
            </label>
          </div>

          {hints.length > 0 && (
            <div className="inbox-hints">
              <span>{t.suggestedLabel}</span>
              <p>{hints.join(' · ')}</p>
            </div>
          )}

          <div className="inbox-editor-foot">
            <span className="inbox-foot-note">
              {feedback ? (
                <span role={feedback === 'error' ? 'alert' : 'status'} className={feedback === 'error' ? 'error' : ''}>
                  {t[feedback]}
                </span>
              ) : t.footHint}
            </span>
            <div className="inbox-foot-actions">
              {(hasNext || items.length > 1) && (
                <Button variant="ghost" disabled={busy} onClick={skipToNext}>{t.skip}</Button>
              )}
              {item.spaceType === 'PERSONAL_DRAFT' && !publishOnSave && (
                <Button variant="secondary" disabled={busy} onClick={() => void run(() => save(true))}>
                  <Users />{t.publish}
                </Button>
              )}
              <InboxSaveButton hasNext={hasNext} busy={busy} onClick={() => void run(() => save(publishOnSave))} />
            </div>
          </div>
        </article>
      </div>
    </PageShell>
  )
}
