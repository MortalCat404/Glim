import { UPLOAD_LIMITS_BYTES, type AssetDto, type CreateAnnotationRequest, type DuplicateMatchDto, type LicenseType, type TechniqueDto } from '@glim/contracts'
import { Check, CloudUpload, Link2, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { LicenseSelect } from '../../components/ui/LicenseBadge.js'
import { Select } from '../../components/ui/Select.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { useLocale } from '../../i18n/locale.js'
import { ApiClientError } from '../../lib/api-client.js'
import { captureApi } from './api.js'
import { useCaptureCopy } from './copy.js'
import { DuplicateNotice } from './DuplicateNotice.js'
import { FilmstripTrimmer, type Trim } from './FilmstripTrimmer.js'
import { isEditing, readTransfer, validLink } from './shortcuts.js'
import './capture.css'

const supported = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'video/mp4', 'video/quicktime', 'video/webm']

function fileError(value: CaptureProps['initialSource']) {
  if (!value || typeof value === 'string') return
  if (/\.svgz?$/i.test(value.name) || value.type === 'image/svg+xml') return 'svg'
  if (!supported.includes(value.type) || (value.name.includes('.') && !/\.(png|jpe?g|webp|gif|avif|mp4|mov|qt|webm)$/i.test(value.name))) return 'unsupported'
  if (!value.size) return 'invalidInput'
  if (value.size > UPLOAD_LIMITS_BYTES[value.type.startsWith('video/') ? 'VIDEO' : 'IMAGE']) return 'tooLarge'
}

function captureError(error: unknown) {
  if (error instanceof ApiClientError) {
    switch (error.code) {
      case 'UNSUPPORTED_MEDIA_TYPE': case 'INVALID_FILE_SIGNATURE': return 'unsupported'
      case 'FILE_TOO_LARGE': return 'tooLarge'
      case 'SSRF_BLOCKED': return 'blocked'
      case 'VALIDATION_ERROR': return 'invalidInput'
      case 'FORBIDDEN': return 'denied'
    }
  }
  return 'failed'
}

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
  const [source, setSource] = useState(fileError(initialSource) ? null : initialSource)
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
  const [error, setError] = useState<keyof typeof t | undefined>(() => fileError(initialSource))
  const [saved, setSaved] = useState('')
  const disabled = busy || !!partial
  const [override, setOverride] = useState<LicenseType>()
  const license = override ?? (url ? 'EXTERNAL_INSPIRATION' : 'INTERNAL_ORIGINAL')
  const annotation: CreateAnnotationRequest | undefined = techniqueId
    ? trim ? { techniqueId, scopeType: 'TIME_RANGE', ...trim } : { techniqueId, scopeType: 'WHOLE' } : undefined

  function change(value: File | string | null) {
    if (disabled || source === value) return
    const issue = fileError(value)
    if (issue) { setError(issue); return }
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
    }).catch(err => { if (!signal.aborted) setError(captureError(err)) })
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
        asset = (await captureApi.create({ uploadSessionId: session, licenseType: license })).asset
      } else {
        asset = (await captureApi.create({ sourceUrl: url, ...meta })).asset
      }
      setPartial(undefined)
      setSaved(asset.code)
      setSource(null)
      setOverride(undefined)
      setMatches([])
      setSession('')
      setTrim(undefined)
      setTechnique('')
      setWhy('')
      onSaved?.(asset)
    } catch (err) {
      setError(completed ? 'partial' : captureError(err))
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
      <input type="file" hidden accept={supported.join(',')} ref={fileInput} onChange={e => {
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
      <label className="field">{t.why}<Textarea rows={4} placeholder={t.whyHint} value={why}
        disabled={disabled} onChange={e => setWhy(e.target.value)} /></label>
      <label className="field">{t.destination}
        <Select value={space} disabled={disabled}
          onChange={e => setSpace(e.target.value === 'TEAM_PUBLIC' ? 'TEAM_PUBLIC' : 'PERSONAL_DRAFT')}>
          <option value="PERSONAL_DRAFT">{t.draft}</option><option value="TEAM_PUBLIC">{t.team}</option>
        </Select>
      </label>
      <LicenseSelect value={license} disabled={disabled} onChange={setOverride} />
      {offerNotes && <div className="capture-note">
        {trim && <p>{t.rangeHint}</p>}
        <Select aria-label={t.technique} disabled={disabled} value={techniqueId}
          onChange={e => setTechnique(e.target.value)}>
          <option value="">{trim ? t.segment : t.technique}</option>
          {techniques.map(row => <option key={row.id} value={row.id}>{locale === 'en' ? row.nameEn : row.nameZh}</option>)}
        </Select>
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
