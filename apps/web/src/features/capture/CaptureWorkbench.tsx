import type { AssetDto, CreateAnnotationRequest, DuplicateMatchDto, TechniqueDto } from '@glim/contracts'
import { Check, CloudUpload, Link2, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { useLocale } from '../../i18n/locale.js'
import { ApiClientError } from '../../lib/api-client.js'
import { captureApi } from './api.js'
import { useCaptureCopy } from './copy.js'
import { DuplicateNotice } from './DuplicateNotice.js'
import { FilmstripTrimmer, type Trim } from './FilmstripTrimmer.js'
import { isEditing, readTransfer, validLink } from './shortcuts.js'
import './capture.css'

export interface CaptureProps {
  initialSource?: File | string | null
  defaultSpace?: 'PERSONAL_DRAFT' | 'TEAM_PUBLIC'
  onSaved?: (asset: AssetDto) => void
}

function usePaste(receive: (source: File | string) => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    // Let the native paste event carry the bytes. The shell's legacy shortcut
    // would otherwise preventDefault() on keydown and discard the clipboard.
    function allowPaste(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v' && !isEditing(event.target)) {
        event.stopPropagation()
      }
    }
    function paste(event: ClipboardEvent) {
      if (event.defaultPrevented || isEditing(event.target)) return
      const value = readTransfer(event.clipboardData)
      if (!value) return
      event.preventDefault()
      receive(value)
    }
    window.addEventListener('keydown', allowPaste, true)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', allowPaste, true)
      window.removeEventListener('paste', paste)
    }
  }, [receive, enabled])
}

export function CaptureWorkbench({ initialSource = null, defaultSpace = 'PERSONAL_DRAFT', onSaved }: CaptureProps) {
  const { locale } = useLocale()
  const t = useCaptureCopy()
  const fileInput = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState(initialSource)
  const file = source && typeof source !== 'string' ? source : null
  const url = typeof source === 'string' ? source.trim() : ''
  const [preview, setPreview] = useState('')
  const [why, setWhy] = useState('')
  const [space, setSpace] = useState(defaultSpace)
  const [trim, setTrim] = useState<Trim>()
  const [techniques, setTechniques] = useState<TechniqueDto[]>([])
  const [techniqueId, setTechnique] = useState('')
  const [session, setSession] = useState('')
  const [retry, setRetry] = useState(0)
  const [partial, setPartial] = useState<AssetDto>()
  const [matches, setMatches] = useState<DuplicateMatchDto[]>([])
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<keyof typeof t>()
  const [saved, setSaved] = useState('')
  const disabled = busy || !!partial
  const license = url ? 'EXTERNAL_INSPIRATION' : 'INTERNAL_ORIGINAL'
  const annotation: CreateAnnotationRequest | undefined = techniqueId
    ? trim ? { techniqueId, scopeType: 'TIME_RANGE', ...trim } : { techniqueId, scopeType: 'WHOLE' } : undefined

  function change(value: File | string | null) {
    if (disabled || source === value) return
    if (value && typeof value !== 'string' && !/^(image|video)\//.test(value.type)) {
      setError('invalid')
      return
    }
    setSource(value)
    setSession('')
    setPreview('')
    setMatches([])
    setTrim(undefined)
    setTechnique('')
    setSaved('')
    setError(undefined)
  }
  usePaste(change, !disabled)
  useEffect(() => {
    if (!file) return
    const local = URL.createObjectURL(file)
    setPreview(local)
    return () => URL.revokeObjectURL(local)
  }, [file])
  useEffect(() => {
    if (!file) return
    const controller = new AbortController()
    const { signal } = controller
    void captureApi.stage(file, signal).then(result => {
      if (signal.aborted) return
      setSession(result.sessionId)
      setMatches(result.duplicates)
    }).catch(() => { if (!signal.aborted) setError('failed') })
    return () => controller.abort()
  }, [file, retry])

  const offerNotes = !!trim || matches.length > 0
  useEffect(() => {
    if (!offerNotes) return
    const controller = new AbortController()
    void captureApi.techniques(controller.signal).then(rows => {
      if (!controller.signal.aborted) setTechniques(rows)
    }).catch(() => { if (!controller.signal.aborted) setTechniques([]) })
    return () => controller.abort()
  }, [offerNotes])

  async function save(action: 'check' | 'new' | 'merge', target?: string) {
    if (busy) return
    if (!file && !validLink(url)) return setError('invalid')
    setBusy(true)
    setError(undefined)
    const reason = why.trim()
    const meta = { spaceType: space, licenseType: license, whySaved: reason || null } as const
    let completed = partial
    try {
      if (action === 'check' && url) {
        const found = await captureApi.checkDuplicates({ sourceUrl: url })
        if (found.length) {
          setMatches(found)
          return
        }
      }
      let asset: AssetDto
      if (action === 'merge' && target) {
        asset = await captureApi.merge(target, {
          ...(reason && { appendWhySaved: reason }), ...(annotation && { annotations: [annotation] }),
        })
      } else if (file) {
        // PUT is speculative. Only complete after the duplicate decision, once per session.
        completed ??= (await captureApi.complete(session, meta)).asset
        setPartial(completed)
        if (annotation && !completed.annotations.length) {
          const note = await captureApi.annotate(completed.id, annotation)
          completed = { ...completed, annotations: [note] }
          setPartial(completed)
        }
        // Re-index the verified upload without sending a stale copy of its metadata.
        asset = (await captureApi.create({ uploadSessionId: session })).asset
      } else {
        asset = (await captureApi.create({ sourceUrl: url, ...meta })).asset
      }
      setPartial(undefined)
      setSaved(asset.code)
      setSource(null)
      setMatches([])
      setSession('')
      setTrim(undefined)
      setTechnique('')
      setWhy('')
      onSaved?.(asset)
    } catch (err) {
      setError(completed ? 'partial' : err instanceof ApiClientError && err.code === 'FORBIDDEN' ? 'forbidden' : 'failed')
    } finally {
      setBusy(false)
    }
  }

  return <section className="capture-workbench" aria-label={t.title}
    onDragOver={e => { e.preventDefault(); if (!disabled) setDragging(true) }}
    onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
    onDrop={e => {
      e.preventDefault()
      setDragging(false)
      const value = readTransfer(e.dataTransfer)
      if (value) change(value)
      else setError('invalid')
    }}>
    <div className="capture-source">
      <input type="file" hidden accept="image/*,video/*" ref={fileInput} onChange={e => {
        const value = e.currentTarget.files?.[0]
        if (value) change(value)
        e.currentTarget.value = ''
      }} />
      <div className="capture-stage" data-active={dragging}>
        {file ? preview && (file.type.startsWith('video/')
          ? <FilmstripTrimmer key={preview} src={preview} onChange={setTrim} />
          : <img src={preview} alt={file.name} />)
          : <button type="button" className="capture-choose" disabled={disabled} onClick={() => fileInput.current?.click()}>
            <CloudUpload /><strong>{t.drop}</strong>
            <span>{t.paste} <kbd>⌘V</kbd> <kbd>Ctrl V</kbd></span>
            <span className="btn secondary"><Plus />{t.browse}</span>
          </button>}
      </div>
      {file ? <div className="capture-row">
        <span className="capture-name">{file.name}</span>
        <span role="status">{session ? t.ready : !error && t.uploading}</span>
        <Button size="sm" disabled={disabled} onClick={() => fileInput.current?.click()}>{t.replace}</Button>
        <Button size="icon" aria-label={t.clear} disabled={disabled} onClick={() => change(null)}><X /></Button>
      </div> : <label className="capture-link"><Link2 />
        <input type="url" className="input" aria-label={t.url} placeholder={t.urlHint} value={typeof source === 'string' ? source : ''}
          disabled={busy} onChange={e => change(e.target.value)} />
      </label>}
    </div>
    <div className="capture-meta">
      <label>{t.why}<textarea className="input" rows={4} placeholder={t.whyHint} value={why}
        disabled={disabled} onChange={e => setWhy(e.target.value)} /></label>
      <label>{t.destination}
        <select className="input" value={space} disabled={disabled}
          onChange={e => setSpace(e.target.value === 'TEAM_PUBLIC' ? 'TEAM_PUBLIC' : 'PERSONAL_DRAFT')}>
          <option value="PERSONAL_DRAFT">{t.draft}</option><option value="TEAM_PUBLIC">{t.team}</option>
        </select>
      </label>
      <LicenseBadge license={license} />
      {offerNotes && <div className="capture-note">
        {trim && <p>{t.rangeHint}</p>}
        <select className="input" aria-label={t.technique} disabled={disabled} value={techniqueId}
          onChange={e => setTechnique(e.target.value)}>
          <option value="">{trim ? t.segment : t.technique}</option>
          {techniques.map(row => <option key={row.id} value={row.id}>{locale === 'en' ? row.nameEn : row.nameZh}</option>)}
        </select>
      </div>}
      {error && <p className="error" role="alert">{t[error]} {file && !session &&
        <Button size="sm" onClick={() => { setError(undefined); setRetry(n => n + 1) }}>{t.retry}</Button>}</p>}
      {saved && <span role="status" className="capture-row"><Check />{t.saved} {saved}</span>}
      {matches.length && !partial ? <DuplicateNotice matches={matches} canMerge={!!why.trim() || !!annotation} busy={busy}
        onMerge={id => void save('merge', id)} onSaveNew={() => void save('new')} /> :
        <Button variant="primary" disabled={busy || (file ? !session : !url)} onClick={() => void save('check')}>
          {busy ? t.saving : partial ? t.retry : t.save}
        </Button>}
    </div>
  </section>
}

export interface CaptureModalProps extends CaptureProps {
  open: boolean
  onClose: () => void
  onOpen?: () => void
}

export function CaptureModal({ open, onClose, onOpen, onSaved, ...props }: CaptureModalProps) {
  const t = useCaptureCopy()
  const [pasted, setPasted] = useState<File | string | null>(null)
  usePaste(value => { setPasted(value); onOpen?.() }, !open && !pasted)
  const close = () => { setPasted(null); onClose() }
  return <Dialog title={t.title} open={open || !!pasted} onClose={close}>
    {(open || pasted) && <CaptureWorkbench {...props} initialSource={pasted ?? props.initialSource ?? null}
      onSaved={asset => { onSaved?.(asset); close() }} />}
  </Dialog>
}
