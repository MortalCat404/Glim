import type { AnnotationDto, AssetDto, TechniqueDto, UpdateAssetRequest } from '@glim/contracts'
import { ArrowRight, ChevronLeft, ChevronRight, Inbox, RefreshCw, RotateCw, Users } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Button } from '../../components/ui/Button.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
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
        asset.motionCode ? <pre>{asset.motionCode}</pre> :
        idea ? <div><p>{idea.trigger}</p><strong>{idea.change}</strong><p>{idea.endState}</p></div> :
        !asset.sha256 ? <strong>{asset.sourceDomain || asset.code}</strong> :
        asset.processState !== 'READY' ? <p role="status">{t.processing}</p> :
        asset.mediaType === 'IMAGE' ? <img alt={asset.title ?? asset.code} src={media(asset, 'thumb_480')} /> :
        <video controls ref={video} playsInline preload="metadata" poster={media(asset, 'poster')}
          src={media(asset, 'original')} />}
    </div>
    {asset.sourceUrl && <a href={asset.sourceUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      {asset.sourceUrl}</a>}
  </div>
}

interface Edits { title: string; whySaved: string; useTags: string }

function fields(asset: AssetDto): Edits {
  return { title: asset.title ?? '', whySaved: asset.whySaved ?? '', useTags: asset.useTags.join(', ') }
}

function changes(asset: AssetDto, draft: Edits): UpdateAssetRequest {
  const original = fields(asset)
  return {
    ...(draft.title !== original.title && { title: draft.title.trim() || null }),
    ...(draft.whySaved !== original.whySaved && { whySaved: draft.whySaved.trim() || null }),
    ...(draft.useTags !== original.useTags && { useTags: draft.useTags.split(/[,，]/).map(v => v.trim()).filter(Boolean) }),
  }
}

export function withAnnotations(item: InboxItem, notes: AnnotationDto[]): InboxItem {
  const credit = (list: AnnotationDto[]) => list.some(n => n.state === 'CONFIRMED') ? 30 : 0
  return { ...item, annotations: notes, completeness: item.completeness - credit(item.annotations) + credit(notes) }
}

export function InboxPage() {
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

  const header = <header className="inbox-toolbar">
    <h1>{t.inbox}</h1>
    <label className="inbox-check"><input type="checkbox" checked={team} disabled={busy}
      onChange={e => setTeam(e.target.checked)} />{t.include}</label>
    <Button size="icon" aria-label={t.refresh} disabled={loading || busy} onClick={() => setReload(n => n + 1)}>
      <RefreshCw />
    </Button>
    {item && <nav>
      <Button size="sm" disabled={busy || !index} onClick={() => move(-1)} aria-label={t.prev} aria-keyshortcuts="K">
        <ChevronLeft /><kbd>K</kbd>
      </Button>
      <span>{index + 1} / {items.length}{cursor && '+'}</span>
      <Button size="sm" disabled={busy || (!cursor && index === items.length - 1)}
        onClick={() => move(1)} aria-label={t.next} aria-keyshortcuts="J"><kbd>J</kbd><ChevronRight /></Button>
    </nav>}
  </header>

  if (!item) return <div className="inbox-page">{header}
    <div className="inbox-empty"><Inbox />
      {feedback === 'error' ? <><p role="alert">{t.error}</p>
        <Button onClick={() => setReload(n => n + 1)}>{t.retry}</Button></> :
        <p role="status">{loading ? t.loading : t.empty}</p>}
    </div>
  </div>

  const draft = edits[item.id] ?? fields(item)
  function edit(patch: Partial<Edits>) {
    setFeedback(undefined)
    setEdits(prev => ({ ...prev, [item!.id]: { ...draft, ...patch } }))
  }
  function replace(updated: InboxItem) {
    setItems(prev => prev.map(row => row.id === updated.id ? updated : row))
  }

  async function save(publish: boolean) {
    if (!item) return
    const patch = changes(item, draft)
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

  return <div className="inbox-page" aria-busy={busy}>
    {header}
    <div className="inbox-editor">
      <InboxPreview key={item.id} asset={item} video={video} busy={busy} retry={() => void run(async () => {
        await inboxApi.retry(item.id)
        replace({ ...item, processState: 'PENDING', processError: null })
      })} />
      <div className="inbox-fields">
        <div className="inbox-actions">
          <code>{item.code}</code><LicenseBadge license={item.licenseType} />
          <span>{item.spaceType === 'PERSONAL_DRAFT' ? t.draft : t.team}</span>
        </div>
        <div>
          <div className="inbox-score">{t.complete}<strong>{item.completeness}%</strong></div>
          <div className="inbox-progress" role="progressbar" aria-label={t.complete} aria-valuenow={item.completeness}
            aria-valuemin={0} aria-valuemax={100}><span style={{ transform: `scaleX(${item.completeness / 100})` }} /></div>
        </div>
        <label>{t.title}<input className="input" value={draft.title} placeholder={t.titleHint} disabled={busy}
          onChange={e => edit({ title: e.target.value })} /></label>
        <label>{t.why}<textarea className="input" rows={3} value={draft.whySaved} placeholder={t.whyHint} disabled={busy}
          onChange={e => edit({ whySaved: e.target.value })} /></label>
        <label>{t.useTags}<input className="input" value={draft.useTags} disabled={busy}
          onChange={e => edit({ useTags: e.target.value })} /></label>
        <div className="inbox-actions">
          <Button variant="primary" disabled={busy} onClick={() => void run(() => save(false))}>{t.save}<ArrowRight /></Button>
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
      onConfirm={note => void run(async () => {
        const confirmed = await inboxApi.confirm(item.id, note.id)
        replace(withAnnotations(item, item.annotations.map(n => n.id === note.id ? confirmed : n)))
      })}
      onReject={note => void run(async () => {
        await inboxApi.reject(item.id, note.id)
        replace(withAnnotations(item, item.annotations.filter(n => n.id !== note.id)))
      })} />
  </div>
}
