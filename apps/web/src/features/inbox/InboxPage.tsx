import type { AnnotationDto, AssetDto, Locale, TechniqueDto, UpdateAssetRequest } from '@glim/contracts'
import { ArrowRight, ChevronLeft, ChevronRight, Inbox, RefreshCw, RotateCw, Users } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { PageHeader, PageShell } from '../../components/ui/PageShell.js'
import { Button } from '../../components/ui/Button.js'
import { MotionSandbox } from '../../components/sandbox/index.js'
import { Input } from '../../components/ui/Input.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { useLocale } from '../../i18n/locale.js'
import { formatFacetTag, parseFacetTags } from '../search/copy.js'
import { validLink } from '../capture/shortcuts.js'
import { ExternalReference, isBookmark } from '../detail/AssetPreview.js'
import { LicenseSelect } from '../../components/ui/LicenseBadge.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { AnnotationTimeline } from './AnnotationTimeline.js'
import { inboxApi, type InboxItem } from './api.js'
import { useInboxCopy } from './copy.js'
import { inboxStep, media, preloadNeighbors } from './navigation.js'
import './inbox.css'

interface PreviewProps {
  asset: InboxItem
  video: RefObject<HTMLVideoElement | null>
  busy: boolean
  retry: () => void
}

export function InboxPreview({ asset, video, busy, retry }: PreviewProps) {
  const t = useInboxCopy()
  const failed = asset.processState === 'FAILED'
  const idea = asset.motionIdea
  return <div className="inbox-preview">
    <div className="inbox-viewer">
      {failed ? <div role="alert"><p>{t.failed}</p>
        <Button disabled={busy} onClick={retry}><RotateCw />{t.retry}</Button></div> :
        isBookmark(asset) ? <ExternalReference asset={asset} /> :
        asset.mediaType === 'UI_MOTION' && asset.motionKind === 'CODE' && asset.motionCode ?
          <MotionSandbox className="inbox-motion" mode="viewport" motionKind="CODE"
            motionCode={asset.motionCode} motionParams={asset.motionParams}
            sandboxOrigin={import.meta.env.VITE_SANDBOX_ORIGIN ?? null} /> :
        idea ? <div><p>{idea.trigger}</p><strong>{idea.change}</strong><p>{idea.endState}</p></div> :
        !asset.sha256 ? <strong>{asset.sourceDomain || asset.code}</strong> :
        asset.processState !== 'READY' ? <p role="status">{t.processing}</p> :
        asset.mediaType === 'IMAGE' ? <img alt={asset.title ?? asset.code} src={media(asset, 'thumb_480')} /> :
        <video controls ref={video} playsInline preload="metadata" poster={media(asset, 'poster')}
          src={media(asset, 'original')} />}
    </div>
    {!isBookmark(asset) && asset.sourceUrl && validLink(asset.sourceUrl) && <a href={asset.sourceUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      {asset.sourceUrl}</a>}
  </div>
}

interface Edits {
  title: string; whySaved: string; useTags: string; styleTags: string; licenseType: AssetDto['licenseType']
}

function fields(asset: AssetDto, locale: Locale): Edits {
  const tags = (values: string[]) => values.map(value => formatFacetTag(value, locale)).join(', ')
  return { title: asset.title ?? '', whySaved: asset.whySaved ?? '', useTags: tags(asset.useTags),
    styleTags: tags(asset.styleTags), licenseType: asset.licenseType }
}

export function changes(asset: AssetDto, draft: Edits, locale: Locale): UpdateAssetRequest {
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
  return <Button variant="primary" disabled={busy} onClick={onClick}>
    {hasNext ? <>{t.save}<ArrowRight /></> : t.saveChanges}
  </Button>
}

export function InboxPage() {
  const { locale } = useLocale()
  const t = useInboxCopy()
  const [items, setItems] = useState<InboxItem[]>([])
  const [index, select] = useState(0)
  const [cursor, setCursor] = useState<string | null>(null)
  const [team, setTeam] = useState(false)
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<'error' | 'saved' | 'published'>()
  const [edits, setEdits] = useState<Record<string, Edits>>({})
  const [techniques, setTechniques] = useState<TechniqueDto[]>([])
  const video = useRef<HTMLVideoElement>(null)
  const item = items[index]
  const currentDraft = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    currentDraft.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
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
    void inboxApi.techniques(signal).then(list => {
      if (!signal.aborted) setTechniques(list)
    }).catch(() => { if (!signal.aborted) setTechniques([]) })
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

  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (playbackCoordinator.getSnapshot().detailOwnerId) return
      const step = inboxStep(event)
      if (!step) return
      event.preventDefault()
      move(step)
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })

  const hasNext = index + 1 < items.length || !!cursor
  const showQueue = items.length > 1 || !!cursor
  const header = <PageHeader title={t.inbox} actions={<>
    <label className="inbox-check"><input type="checkbox" checked={team} disabled={busy}
      onChange={e => setTeam(e.target.checked)} />{t.include}</label>
    <Button size="icon" aria-label={t.refresh} disabled={loading || busy} onClick={() => setReload(n => n + 1)}>
      <RefreshCw />
    </Button>
    {item && showQueue && <nav className="inbox-nav">
      <Button size="sm" disabled={busy || !index} onClick={() => move(-1)} aria-label={t.prev} aria-keyshortcuts="K">
        <ChevronLeft /><kbd>K</kbd>
      </Button>
      <span>{index + 1} / {items.length}{cursor && '+'}</span>
      <Button size="sm" disabled={busy || !hasNext}
        onClick={() => move(1)} aria-label={t.next} aria-keyshortcuts="J"><kbd>J</kbd><ChevronRight /></Button>
    </nav>}
  </>} />

  if (!item) return <PageShell className="inbox-page">{header}
    <div className="inbox-empty"><Inbox />
      {feedback === 'error' ? <><p role="alert">{t.error}</p>
        <Button onClick={() => setReload(n => n + 1)}>{t.retry}</Button></> :
        <p role="status">{loading ? t.loading : t.empty}</p>}
    </div>
  </PageShell>

  const draft = edits[item.id] ?? fields(item, locale)
  function edit(patch: Partial<Edits>) {
    setFeedback(undefined)
    setEdits(prev => ({ ...prev, [item!.id]: { ...draft, ...patch } }))
  }
  function replace(updated: InboxItem) {
    setItems(prev => prev.map(row => row.id === updated.id ? updated : row))
  }

  async function save(publish: boolean) {
    if (!item) return
    const patch = changes(item, draft, locale)
    if (Object.keys(patch).length) {
      const saved = await inboxApi.update(item.id, patch)
      replace({ ...item, ...saved })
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
      setFeedback('published')
    } else {
      if (index + 1 < items.length) select(index + 1)
      else if (cursor) await nextPage()
      setFeedback('saved')
    }
  }

  return <PageShell className="inbox-page" aria-busy={busy}>
    {header}
    {showQueue && <nav className="inbox-queue" aria-label={t.queue}>
      {items.map((entry, position) => <button key={entry.id} type="button"
        ref={entry.id === item.id ? currentDraft : undefined} aria-current={entry.id === item.id} disabled={busy} onClick={() => move(position - index)}>
        <code>{entry.code}</code> {entry.title || entry.sourceDomain || entry.whySaved}
      </button>)}
      {cursor && <Button disabled={busy} onClick={() => void run(nextPage)}>{t.loadMore}</Button>}
    </nav>}
    <div className="inbox-editor">
      <InboxPreview key={item.id} asset={item} video={video} busy={busy} retry={() => void run(async () => {
        await inboxApi.retry(item.id)
        replace({ ...item, processState: 'PENDING', processError: null })
      })} />
      <div className="inbox-fields">
        <div className="inbox-actions">
          <code>{item.code}</code>
          <span>{item.spaceType === 'PERSONAL_DRAFT' ? t.draft : t.team}</span>
        </div>
        <div>
          <div className="inbox-score">{t.complete}<strong>{item.completeness}%</strong></div>
          <div className="inbox-progress" role="progressbar" aria-label={t.complete} aria-valuenow={item.completeness}
            aria-valuemin={0} aria-valuemax={100}><span style={{ transform: `scaleX(${item.completeness / 100})` }} /></div>
        </div>
        <label className="field">{t.title}<Input value={draft.title} placeholder={t.titleHint} disabled={busy}
          onChange={e => edit({ title: e.target.value })} /></label>
        <label className="field">{t.why}<Textarea rows={3} value={draft.whySaved} placeholder={t.whyHint} disabled={busy}
          onChange={e => edit({ whySaved: e.target.value })} /></label>
        <LicenseSelect value={draft.licenseType} onChange={licenseType => edit({ licenseType })} disabled={busy} />
        <div className="inbox-tags">
          <label className="field">{t.useTags}<Input value={draft.useTags} disabled={busy}
            onChange={e => edit({ useTags: e.target.value })} /></label>
          <label className="field">{t.styleTags}<Input value={draft.styleTags} disabled={busy}
            onChange={e => edit({ styleTags: e.target.value })} /></label>
        </div>
        <div className="inbox-actions">
          <InboxSaveButton hasNext={hasNext} busy={busy} onClick={() => void run(() => save(false))} />
          {item.spaceType === 'PERSONAL_DRAFT' && <Button disabled={busy} onClick={() => void run(() => save(true))}>
            <Users />{t.publish}
          </Button>}
        </div>
        {feedback && <p role={feedback === 'error' ? 'alert' : 'status'}>{t[feedback]}</p>}
      </div>
    </div>
    <AnnotationTimeline key={item.id} asset={item} techniques={techniques} disabled={busy}
      onSeek={ms => { if (video.current) video.current.currentTime = ms / 1000 }}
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
      })} />
  </PageShell>
}
