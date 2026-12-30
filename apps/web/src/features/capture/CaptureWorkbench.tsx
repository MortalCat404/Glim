import {
  UPLOAD_LIMITS_BYTES, type AssetDto, type CreateAnnotationRequest, type DomainDto,
  type DuplicateMatchDto, type LicenseType, type MotionParams, type TechniqueDto, type UserRole,
} from '@glim/contracts'
import { Check, ChevronDown, CloudUpload, Link2, Plus, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { Input } from '../../components/ui/Input.js'
import { LicenseBadge, LicenseSelect } from '../../components/ui/LicenseBadge.js'
import { Select } from '../../components/ui/Select.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { useLocale } from '../../i18n/locale.js'
import { ApiClientError } from '../../lib/api-client.js'
import { usePresets } from '../search/copy.js'
import { ProposeTechniqueDialog, TechniquePicker } from '../taxonomy/index.js'
import { captureApi } from './api.js'
import { CoverPicker } from './CoverPicker.js'
import { useCaptureCopy } from './copy.js'
import { DuplicateNotice } from './DuplicateNotice.js'
import { FilmstripTrimmer, type Trim } from './FilmstripTrimmer.js'
import { deriveAutoTitle } from './motion-parser.js'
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
  userRole?: UserRole | undefined
  onSaved?: (asset: AssetDto, opts?: { keepOpen?: boolean }) => void
}

function usePaste(receive: (source: File | string) => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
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

export function CaptureWorkbench({
  initialSource = null,
  defaultSpace = 'PERSONAL_DRAFT',
  userRole = 'MEMBER',
  onSaved,
}: CaptureProps) {
  const { locale } = useLocale()
  const t = useCaptureCopy()
  const fileInput = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState(fileError(initialSource) ? null : initialSource)
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const file = source && typeof source !== 'string' ? source : null
  const url = typeof source === 'string' ? source.trim() : ''
  const [preview, setPreview] = useState('')
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  const [title, setTitle] = useState(() => deriveAutoTitle(fileError(initialSource) ? null : initialSource))
  const [titleEdited, setTitleEdited] = useState(false)
  const [why, setWhy] = useState('')
  const [useTags, setUseTags] = useState<string[]>([])
  const [specsOpen, setSpecsOpen] = useState(false)
  const [specPoints, setSpecPoints] = useState<string[]>([])
  const [specDraft, setSpecDraft] = useState('')
  const [askAi, setAskAi] = useState('')
  const [keepTiming, setKeepTiming] = useState(false)
  const [keepOpen, setKeepOpen] = useState(false)
  const [space, setSpace] = useState(defaultSpace)
  const [trim, setTrim] = useState<Trim>()
  const [techniques, setTechniques] = useState<TechniqueDto[]>([])
  const [domains, setDomains] = useState<DomainDto[]>([])
  const [techniqueId, setTechnique] = useState('')
  const [proposeQuery, setProposeQuery] = useState<string | null>(null)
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
    ? trim ? { techniqueId, scopeType: 'TIME_RANGE', ...trim } : { techniqueId, scopeType: 'WHOLE' }
    : undefined

  function change(value: File | string | null) {
    if (disabled || source === value) return
    const issue = fileError(value)
    if (issue) { setError(issue); return }
    setSource(value)
    if (value && typeof value !== 'string') setCoverFile(null)
    setSession('')
    setPreview('')
    setDims(null)
    setMatches([])
    setTrim(undefined)
    setSaved('')
    setError(undefined)
    if (!titleEdited) setTitle(deriveAutoTitle(value))
  }

  usePaste(change, !disabled && proposeQuery === null)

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

  useEffect(() => {
    const controller = new AbortController()
    void captureApi.taxonomy(controller.signal).then(snapshot => {
      if (controller.signal.aborted) return
      setDomains(snapshot.domains)
      setTechniques(snapshot.techniques.filter(row => row.status === 'ACTIVE'))
    }).catch(() => {
      if (!controller.signal.aborted) {
        setDomains([])
        setTechniques([])
      }
    })
    return () => controller.abort()
  }, [])

  function buildSpecsPayload(): MotionParams | undefined {
    const cleanSpecs = specPoints.map(s => s.trim()).filter(Boolean)
    const cleanAsk = askAi.trim()
    const range = trim && trim.endMs > trim.startMs ? { startMs: trim.startMs, endMs: trim.endMs } : undefined
    if (!cleanSpecs.length && !cleanAsk && !keepTiming && !range) return undefined
    return {
      ...(cleanSpecs.length && { specPoints: cleanSpecs }),
      ...(cleanAsk && { askAi: cleanAsk }),
      ...(keepTiming && { keepTiming: true }),
      ...(range && { captureRangeMs: range }),
    }
  }

  function addSpecBullet() {
    const clean = specDraft.trim()
    if (!clean || specPoints.length >= 12) return
    setSpecPoints(prev => [...prev, clean])
    setSpecDraft('')
  }

  async function save(action: 'check' | 'new' | 'merge', target?: string) {
    if (busy) return
    if (!file && !validLink(url)) return setError('invalid')
    setBusy(true)
    setError(undefined)
    const reason = why.trim()
    const cleanTitle = title.trim()
    const specsPayload = buildSpecsPayload()
    const meta = {
      title: cleanTitle || null,
      spaceType: space,
      licenseType: license,
      whySaved: reason || null,
    } as const
    const extraMeta = {
      ...(useTags.length && { useTags }),
      ...(specsPayload && { motionParams: specsPayload }),
    }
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
          ...(reason && { appendWhySaved: reason }),
          ...(annotation && { annotations: [annotation] }),
        })
      } else if (file) {
        completed ??= (await captureApi.complete(session, meta)).asset
        setPartial(completed)
        if (annotation && !completed.annotations.length) {
          const note = await captureApi.annotate(completed.id, annotation)
          completed = { ...completed, annotations: [note] }
          setPartial(completed)
        }
        asset = (await captureApi.create({ uploadSessionId: session, licenseType: license, ...extraMeta })).asset
      } else {
        asset = (await captureApi.create({
          sourceUrl: url,
          ...meta,
          ...extraMeta,
        })).asset
        if (annotation) {
          const note = await captureApi.annotate(asset.id, annotation)
          asset = { ...asset, annotations: [...asset.annotations, note] }
        }
        if (coverFile) {
          asset = await captureApi.uploadAndSetCover(asset.id, coverFile)
        }
      }
      setPartial(undefined)
      setSaved(asset.code)
      setSource(null)
      setCoverFile(null)
      setDims(null)
      setTitle('')
      setTitleEdited(false)
      setOverride(undefined)
      setMatches([])
      setSession('')
      setTrim(undefined)
      setTechnique('')
      setWhy('')
      setUseTags([])
      setSpecPoints([])
      setSpecDraft('')
      setAskAi('')
      setKeepTiming(false)
      onSaved?.(asset, { keepOpen })
    } catch (err) {
      setError(completed ? 'partial' : captureError(err))
    } finally {
      setBusy(false)
    }
  }

  const readySource = Boolean(file ? session : validLink(url))
  const readyIntent = Boolean(title.trim() || why.trim())
  const readySpecs = Boolean(techniqueId || useTags.length || specPoints.length || askAi.trim() || trim)
  const readinessScore = Number(readySource) + Number(readyIntent) + Number(readySpecs)
  const specCount = specPoints.length + (askAi.trim() ? 1 : 0) + (keepTiming ? 1 : 0)

  return (
    <>
      <section
        className="capture-workbench"
        aria-label={t.title}
        onKeyDown={e => {
          if (proposeQuery !== null) return
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy && (file ? Boolean(session) : Boolean(url))) {
            e.preventDefault()
            e.stopPropagation()
            void save(matches.length ? 'new' : 'check')
          }
        }}
        onDragOver={e => { e.preventDefault(); if (!disabled) setDragging(true) }}
        onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
        onDrop={e => {
          e.preventDefault()
          setDragging(false)
          const value = readTransfer(e.dataTransfer)
          if (value) change(value)
          else setError('invalid')
        }}
      >
        <div className="capture-source">
          <input
            type="file"
            hidden
            accept={supported.join(',')}
            ref={fileInput}
            onChange={e => {
              const value = e.currentTarget.files?.[0]
              if (value) change(value)
              e.currentTarget.value = ''
            }}
          />
          <div className="capture-stage" data-active={dragging}>
            {file ? preview && (file.type.startsWith('video/')
              ? <FilmstripTrimmer key={preview} src={preview} onChange={setTrim} />
              : (
                <img
                  src={preview}
                  alt={file.name}
                  onLoad={e => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                />
              )) : (
                <button type="button" className="capture-choose" disabled={disabled} onClick={() => fileInput.current?.click()}>
                  <CloudUpload /><strong>{t.drop}</strong>
                  <span>{t.paste} <kbd>⌘V</kbd> <kbd>Ctrl V</kbd></span>
                  <span className="btn secondary"><Plus />{t.browse}</span>
                </button>
              )}
          </div>
          {file ? (
            <div className="capture-row">
              <span className="capture-name">{file.name}</span>
              {dims && <span className="capture-meta-dim">{dims.w}×{dims.h}</span>}
              <span role="status">{session ? t.ready : !error && t.uploading}</span>
              <Button size="sm" disabled={disabled} onClick={() => fileInput.current?.click()}>{t.replace}</Button>
              <Button size="icon" aria-label={t.clear} disabled={disabled} onClick={() => change(null)}><X /></Button>
            </div>
          ) : (
            <label className="capture-link">
              <Link2 />
              <input
                type="url"
                className="input"
                aria-label={t.url}
                placeholder={t.urlHint}
                value={typeof source === 'string' ? source : ''}
                disabled={busy}
                onChange={e => change(e.target.value)}
              />
            </label>
          )}
          {!file && validLink(url) && (
            <CoverPicker compact file={coverFile} onChangeFile={setCoverFile} disabled={disabled} />
          )}
        </div>

        <div className="capture-inspector">
          <div className="capture-scroll">
            <input
              type="text"
              className="capture-title-input"
              aria-label={t.assetTitle}
              placeholder={t.assetTitleHint}
              value={title}
              disabled={disabled}
              onChange={e => { setTitle(e.target.value); setTitleEdited(true) }}
            />

            <label className="field">
              {t.why}
              <Textarea
                rows={3}
                placeholder={t.whyHint}
                value={why}
                disabled={disabled}
                onChange={e => setWhy(e.target.value)}
              />
            </label>
            <div className="capture-cues">
              {t.whyCues.map(cue => (
                <button
                  key={cue}
                  type="button"
                  className="capture-cue"
                  disabled={disabled}
                  onClick={() => setWhy(prev => prev.trim() ? (prev.includes(cue) ? prev : `${prev.trim()} · ${cue}`) : cue)}
                >
                  + {cue}
                </button>
              ))}
            </div>

            <div className="field">
              <label>{trim ? t.segment : t.technique}</label>
              <TechniquePicker
                techniques={techniques}
                domains={domains}
                value={techniqueId}
                disabled={disabled}
                onChange={setTechnique}
                onPropose={q => setProposeQuery(q)}
              />
              {trim && <small className="tx-hint">{t.rangeHint}</small>}
            </div>

            <div className="field">
              <label>{t.whenToUse}</label>
              <div className="capture-cues">
                {usePresets.map(preset => {
                  const active = useTags.includes(preset.slug)
                  return (
                    <button
                      key={preset.slug}
                      type="button"
                      className="capture-cue"
                      aria-pressed={active}
                      disabled={disabled}
                      onClick={() => setUseTags(prev => active ? prev.filter(x => x !== preset.slug) : [...prev, preset.slug])}
                    >
                      {locale === 'en' ? preset.en : preset.zh}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="capture-card">
              <button
                type="button"
                className="capture-card-hd"
                aria-expanded={specsOpen}
                onClick={() => setSpecsOpen(v => !v)}
              >
                <Sparkles style={{ width: 14, height: 14, color: 'var(--brand-fg)' }} />
                <span>{t.specsGuide}</span>
                {specCount > 0 && <span className="capture-card-badge">{specCount}</span>}
                <ChevronDown style={{ width: 14, height: 14, transform: specsOpen ? 'rotate(180deg)' : undefined, transition: 'transform .16s var(--ease-out)' }} />
              </button>
              {specsOpen && (
                <div className="capture-card-body">
                  {specPoints.length > 0 && (
                    <div className="capture-spec-list">
                      {specPoints.map((bullet, idx) => (
                        <div key={idx} className="capture-spec-item">
                          <span>• {bullet}</span>
                          <button type="button" aria-label="Remove spec" onClick={() => setSpecPoints(prev => prev.filter((_, i) => i !== idx))}>
                            <X style={{ width: 12, height: 12 }} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <Input
                    value={specDraft}
                    disabled={disabled}
                    placeholder={t.specsPlaceholder}
                    onChange={e => setSpecDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault()
                        e.stopPropagation()
                        addSpecBullet()
                      }
                    }}
                  />
                  <label className="field">
                    {t.askAi}
                    <Input
                      value={askAi}
                      disabled={disabled}
                      placeholder={t.askAiHint}
                      onChange={e => setAskAi(e.target.value)}
                    />
                  </label>
                  <label className="capture-check">
                    <input
                      type="checkbox"
                      checked={keepTiming}
                      disabled={disabled}
                      onChange={e => setKeepTiming(e.target.checked)}
                    />
                    <span>{t.keepTiming}</span>
                  </label>
                </div>
              )}
            </div>

            {error && (
              <p className="error" role="alert">
                {String(t[error])}{' '}
                {file && !session && (
                  <Button size="sm" onClick={() => { setError(undefined); setRetry(n => n + 1) }}>{t.retry}</Button>
                )}
              </p>
            )}
            {saved && <span role="status" className="capture-row"><Check />{t.saved} {saved}</span>}
            {matches.length > 0 && !partial && (
              <DuplicateNotice
                matches={matches}
                canMerge={Boolean(why.trim() || annotation)}
                busy={busy}
                onMerge={id => void save('merge', id)}
                onSaveNew={() => void save('new')}
              />
            )}
          </div>

          <div className="capture-foot">
            <div className="capture-foot-meta">
              <label className="field">
                {t.destination}
                <Select
                  value={space}
                  disabled={disabled}
                  onChange={e => setSpace(e.target.value === 'TEAM_PUBLIC' ? 'TEAM_PUBLIC' : 'PERSONAL_DRAFT')}
                >
                  <option value="PERSONAL_DRAFT">{t.draft}</option>
                  <option value="TEAM_PUBLIC">{t.team}</option>
                </Select>
              </label>
              <LicenseSelect value={license} disabled={disabled} onChange={setOverride} />
            </div>
            <div className="capture-foot-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <LicenseBadge license={license} />
                <span className="capture-dots" title={t.readiness(readinessScore)} aria-label={t.readiness(readinessScore)}>
                  <span className="capture-dot" data-on={readySource} />
                  <span className="capture-dot" data-on={readyIntent} />
                  <span className="capture-dot" data-on={readySpecs} />
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <label className="capture-check">
                  <input type="checkbox" checked={keepOpen} disabled={disabled} onChange={e => setKeepOpen(e.target.checked)} />
                  <span>{t.keepOpen}</span>
                </label>
                {(!matches.length || partial) && (
                  <Button variant="primary" disabled={busy || (file ? !session : !url)} onClick={() => void save('check')}>
                    {busy ? t.saving : partial ? t.retry : t.save}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {proposeQuery !== null && (
        <ProposeTechniqueDialog
          open
          domains={domains}
          techniques={techniques}
          role={userRole}
          context={{
            initialQuery: proposeQuery,
            whySaved: why.trim() || null,
            segmentRange: trim,
          }}
          layer="elevated"
          onClose={() => setProposeQuery(null)}
          onUseExisting={tech => {
            setTechnique(tech.id)
            setProposeQuery(null)
          }}
          onProposed={created => {
            setTechniques(prev => [...prev, created])
            setProposeQuery(null)
          }}
        />
      )}
    </>
  )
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
  return (
    <Dialog title={t.title} className="capture-dialog" open={open || !!pasted} onClose={close}>
      {(open || pasted) && (
        <CaptureWorkbench
          {...props}
          initialSource={pasted ?? props.initialSource ?? null}
          onSaved={(asset, opts) => {
            onSaved?.(asset, opts)
            if (!opts?.keepOpen) close()
          }}
        />
      )}
    </Dialog>
  )
}
