import {
  CreateAssetRequestSchema, LicenseTypeSchema, MotionEntryKindSchema, MotionIdeaSpecSchema,
  type AssetDto, type CreateAssetRequest, type DomainDto, type LicenseType, type MotionEntryKind,
  type TechniqueDto, type UserRole,
} from '@glim/contracts'
import { Braces, ChevronDown, Clapperboard, Lightbulb, Play, RotateCcw, Sparkles, Wand2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type MutableRefObject } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { MotionSandbox, validateSandboxOrigin, type SandboxCaptureFn, type SandboxEvent } from '../../components/sandbox/index.js'
import { Button } from '../../components/ui/Button.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { Input } from '../../components/ui/Input.js'
import { LicenseBadge, LicenseSelect } from '../../components/ui/LicenseBadge.js'
import { Select } from '../../components/ui/Select.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { useLocale } from '../../i18n/locale.js'
import { useTheme } from '../../styles/theme.js'
import { captureApi } from '../capture/api.js'
import { CoverPicker } from '../capture/CoverPicker.js'
import { deriveAutoTitle, evaluateEasingCurve, extractSpecsFromCode } from '../capture/motion-parser.js'
import { usePresets } from '../search/copy.js'
import { ProposeTechniqueDialog, TechniquePicker } from '../taxonomy/index.js'
import { useMotionCopy } from './copy.js'
import { MotionCodeEditor } from './MotionCodeEditor.js'
import { motionParams, presets, recordingInfo, uploadRecording } from './recording.js'
import '../capture/capture.css'
import './studio.css'

export interface MotionStudioProps {
  initialMode?: MotionEntryKind
  userRole?: UserRole | undefined
  onSaved?: (asset: AssetDto, opts?: { keepOpen?: boolean }) => void
}

const icons = { CODE: Braces, RECORDING: Clapperboard, IDEA: Lightbulb }

function starter(label: string) {
  return `import { motion } from 'motion/react'

export default function SpringButton() {
  return (
    <motion.button
      whileHover={{ scale: 1.06 }}
      whileTap={{ scale: 0.9 }}
      transition={{
        type: 'spring',
        stiffness: 380,
        damping: 18
      }}
      style={{
        padding: '14px 26px',
        border: 0, borderRadius: 16,
        color: 'white', background: '#6c4acc',
        fontSize: 16, cursor: 'pointer'
      }}>
      ${label}
    </motion.button>
  )
}`
}

function starterTemplates(label: string) {
  return {
    spring: starter(label),
    pulse: `import { motion } from 'motion/react'

export default function PulseRings() {
  return (
    <div style={{ position: 'relative', width: 120, height: 120, display: 'grid', placeItems: 'center' }}>
      {[0, 0.55, 1.1].map(delay => (
        <motion.span key={delay}
          initial={{ scale: 0.4, opacity: 0.9 }}
          animate={{ scale: 1.65, opacity: 0 }}
          transition={{ duration: 1.8, delay, repeat: Infinity, ease: 'easeOut' }}
          style={{ position: 'absolute', inset: 16, borderRadius: '50%', border: '2px solid #8983ff' }} />
      ))}
      <motion.div animate={{ scale: [1, 1.08, 1] }} transition={{ duration: 1.8, repeat: Infinity }}
        style={{ width: 34, height: 34, borderRadius: '50%', background: '#69efd0' }} />
    </div>
  )
}`,
    card: `import { motion } from 'motion/react'

export default function TiltCard() {
  return (
    <motion.div
      whileHover={{ rotateX: -8, rotateY: 12, scale: 1.04 }}
      transition={{ type: 'spring', stiffness: 280, damping: 20 }}
      style={{
        width: 196, height: 124, borderRadius: 18, padding: 18,
        background: 'linear-gradient(135deg, #6c4acc, #2c2459)',
        color: '#f5f4ff', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
        boxShadow: '0 18px 40px rgb(0 0 0 / 35%)', cursor: 'pointer',
      }}>
      <span style={{ fontSize: 12, opacity: 0.72, fontFamily: 'monospace' }}>GLIM · 3D TILT</span>
      <strong style={{ fontSize: 18 }}>${label}</strong>
    </motion.div>
  )
}`,
    progress: `import { motion } from 'motion/react'

export default function SmoothProgress() {
  return (
    <div style={{ width: 220, display: 'grid', gap: 10 }}>
      <div style={{ height: 10, borderRadius: 999, background: '#26243a', overflow: 'hidden' }}>
        <motion.div
          animate={{ scaleX: [0.12, 1, 0.12] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }}
          style={{ height: '100%', transformOrigin: '0% 50%', background: 'linear-gradient(90deg, #8983ff, #69efd0)' }} />
      </div>
      <span style={{ fontSize: 12, fontFamily: 'monospace', color: '#9c9ab4', textAlign: 'center' }}>cubic-bezier(0.22, 1, 0.36, 1)</span>
    </div>
  )
}`,
  }
}

const narrow = '(max-width: 720px)'
function watchWidth(update: () => void) {
  const media = window.matchMedia(narrow)
  media.addEventListener('change', update)
  return () => media.removeEventListener('change', update)
}

interface ModeDraft {
  title: string
  titleEdited: boolean
  whySaved: string
  spaceType: 'PERSONAL_DRAFT' | 'TEAM_PUBLIC'
  licenseType: LicenseType
  useTags: string[]
  techniqueId: string
  specPoints: string[]
  askAi: string
  keepTiming: boolean
  specsEditedManually: boolean
  extractedCodeSnapshot: string | null
  durationMs: string
  easing: string
  stiffness: string
  damping: string
  mass: string
  trigger: string
  change: string
  endState: string
}

function createInitialDraft(kind: MotionEntryKind): ModeDraft {
  return {
    title: '',
    titleEdited: false,
    whySaved: '',
    spaceType: 'PERSONAL_DRAFT',
    licenseType: 'INTERNAL_ORIGINAL',
    useTags: [],
    techniqueId: '',
    specPoints: [],
    askAi: '',
    keepTiming: false,
    specsEditedManually: false,
    extractedCodeSnapshot: null,
    durationMs: '',
    easing: kind === 'RECORDING' ? 'ease-out' : '',
    stiffness: '',
    damping: '',
    mass: '',
    trigger: '',
    change: '',
    endState: '',
  }
}

type PreviewIssue = { code: string; detail?: string }

export function formatPreviewIssue(
  event: SandboxEvent,
  c: ReturnType<typeof useMotionCopy>,
): PreviewIssue | null {
  if (event.type === 'rendered') return null
  if (event.type === 'csp-violation') {
    return { code: c.errCsp, detail: event.violatedDirective || event.blockedURI }
  }
  const detail = event.message.trim()
  if (event.code === 'DISALLOWED_IMPORT' && /Unsupported import:\s*(?:[@~]\/|\.\.?\/)/.test(detail)) {
    return { code: c.errLocalImport, detail }
  }
  const heading = event.code === 'DISALLOWED_IMPORT' ? c.errImport
    : event.code === 'NO_COMPONENT' ? c.errNoComponent
    : event.code === 'COMPILE_ERROR' ? c.errCompile
    : event.code === 'RUNTIME_ERROR' ? c.errRuntime
    : event.code === 'CODE_TOO_LARGE' ? c.errTooLarge
    : c.previewError
  return detail ? { code: heading, detail } : { code: heading }
}

function CodePane({
  code, change, onExtract, captureRef,
}: {
  code: string
  change: (value: string) => void
  onExtract: () => void
  captureRef: MutableRefObject<SandboxCaptureFn | null>
}) {
  const c = useMotionCopy()
  const { t } = useLocale()
  const { theme } = useTheme()
  const sandboxOrigin = import.meta.env.VITE_SANDBOX_ORIGIN ?? null
  const sandbox = validateSandboxOrigin(typeof window === 'undefined' ? '' : window.location.origin, sandboxOrigin)
  const [preview, setPreview] = useState(code)
  const [revision, reload] = useState(0)
  const [issue, setIssue] = useState<PreviewIssue | null>(null)
  const stack = useSyncExternalStore(watchWidth, () => window.matchMedia(narrow).matches, () => false)
  useEffect(() => {
    if (preview === code) return
    const timer = setTimeout(() => { setPreview(code); setIssue(null) }, 350)
    return () => clearTimeout(timer)
  }, [code, preview])
  function run(source: string) {
    setPreview(source)
    setIssue(null)
    reload(n => n + 1)
  }
  const templates = starterTemplates(c.starter)
  const [tpl, setTpl] = useState<keyof typeof templates>('spring')
  return <>
    <div className="ms-toolbar">
      <span>React · TSX</span>
      <Select size="sm" aria-label={c.template} className="ms-tpl-select" value={tpl}
        onChange={event => {
          const next = event.target.value as keyof typeof templates
          setTpl(next)
          const value = templates[next]
          change(value)
          run(value)
        }}>
        <option value="spring">{c.tplSpring}</option>
        <option value="pulse">{c.tplPulse}</option>
        <option value="card">{c.tplCard}</option>
        <option value="progress">{c.tplProgress}</option>
      </Select>
      <Button size="sm" variant="ghost" onClick={onExtract}><Wand2 />{c.extractCode}</Button>
      <Button size="sm" variant="ghost" onClick={() => {
        const value = templates[tpl]
        change(value)
        run(value)
      }}><RotateCcw />{c.reset}</Button>
      <Button size="sm" onClick={() => run(code)}><Play />{c.run}</Button>
    </div>
    <p className="ms-preview-hint">{c.previewHint}</p>
    <div className="ms-split">
      <Group orientation={stack ? 'vertical' : 'horizontal'}>
        <Panel defaultSize="54%" minSize="27%"><MotionCodeEditor value={code} onChange={change} /></Panel>
        <Separator className="ms-handle" aria-label={c.preview} />
        <Panel minSize="27%">
          <section className="ms-preview" aria-label={c.preview}>
            <strong>{c.preview}</strong>
            {!sandbox.enabled && <p>{t('sandbox_hint')}</p>}
            <MotionSandbox key={revision} mode="immediate" motionKind="CODE" motionCode={preview} theme={theme}
              sandboxOrigin={sandboxOrigin} captureRef={captureRef}
              onEvent={event => setIssue(formatPreviewIssue(event, c))} />
            {issue && (
              <div className="ms-preview-err" role="alert">
                <strong>{issue.code}</strong>
                {issue.detail && <code>{issue.detail}</code>}
              </div>
            )}
          </section>
        </Panel>
      </Group>
    </div>
  </>
}

function Parameters({
  draft, onPatch,
}: {
  draft: ModeDraft
  onPatch: (patch: Partial<ModeDraft>) => void
}) {
  const c = useMotionCopy()
  const list = useId()
  const springObj = {
    ...(draft.stiffness && Number(draft.stiffness) > 0 ? { stiffness: Number(draft.stiffness) } : {}),
    ...(draft.damping !== '' && Number(draft.damping) >= 0 ? { damping: Number(draft.damping) } : {}),
    ...(draft.mass && Number(draft.mass) > 0 ? { mass: Number(draft.mass) } : {}),
  }
  const evaluated = evaluateEasingCurve(draft.easing, Object.keys(springObj).length ? springObj : undefined)

  return <fieldset className="ms-params">
    <legend>{c.curves} · {c.optional}</legend>
    <label className="field">{c.duration}
      <input
        className="input" type="number" name="durationMs" min="0" step="1" placeholder="320"
        value={draft.durationMs} onChange={e => onPatch({ durationMs: e.target.value })}
      />
    </label>
    <label className="field ms-easing">{c.easing}
      <input
        className="input" list={list} name="easing" placeholder="cubic-bezier(0.22, 1, 0.36, 1)"
        value={draft.easing}
        onChange={e => onPatch({ easing: e.target.value })}
        aria-invalid={Boolean(draft.easing.trim()) && !evaluated.valid}
      />
      <datalist id={list}>
        {Object.keys(presets).map(p => <option key={p} value={p} />)}
        <option value="cubic-bezier(0.22, 1, 0.36, 1)">{c.custom}</option>
        <option value="spring(380, 18, 1)">Spring (380, 18, 1)</option>
      </datalist>
      {evaluated.valid && evaluated.path && (
        <svg aria-hidden="true" viewBox="0 0 76 34" fill="none" stroke="currentColor">
          <path opacity=".28" strokeWidth="1" d="M4 6V28H72" />
          <path strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d={evaluated.path} />
        </svg>
      )}
      {Boolean(draft.easing.trim()) && !evaluated.valid && (
        <span className="ms-curve-err" role="alert">{c.invalidCurveShort}</span>
      )}
    </label>
    {(['stiffness', 'damping', 'mass'] as const).map((key, i) => (
      <label className="field" key={key}>{c[key]}
        <input
          className="input" type="number" name={key} min="0" step="any"
          placeholder={['380', '18', '1'][i]}
          value={draft[key]}
          onChange={e => onPatch({ [key]: e.target.value })}
        />
      </label>
    ))}
  </fieldset>
}

function Recording({ file, select, active }: {
  file: File | undefined; select: (file: File | undefined) => void; active: boolean
}) {
  const c = useMotionCopy()
  const [source, setSource] = useState('')
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    if (!active || !file) return
    const url = URL.createObjectURL(file)
    setSource(url)
    return () => URL.revokeObjectURL(url)
  }, [file, active])
  return (
    <div
      className="ms-recording"
      data-active={dragging}
      onDragOver={e => { e.preventDefault(); setDragging(true) }}
      onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
      onDrop={e => {
        e.preventDefault()
        setDragging(false)
        const dropped = e.dataTransfer?.files?.[0]
        if (dropped) select(dropped)
      }}
    >
      <label className="field">{c.recording} · MP4 / MOV / WebM
        <input type="file" accept="video/mp4,video/webm,video/quicktime"
          onChange={e => select(e.target.files?.[0])} />
      </label>
      <small className="tx-hint">{c.recordingDrop}</small>
      {active && file && source && <video src={source} playsInline controls preload="metadata" />}
    </div>
  )
}

export function prepareMotion(mode: MotionEntryKind, data: FormData, code: string, file?: File) {
  const meta = {
    title: String(data.get('title') ?? '').trim() || null,
    whySaved: String(data.get('whySaved') ?? '').trim() || null,
    spaceType: data.get('spaceType') === 'TEAM_PUBLIC' ? 'TEAM_PUBLIC' : 'PERSONAL_DRAFT',
    licenseType: LicenseTypeSchema.parse(data.get('licenseType') ?? 'INTERNAL_ORIGINAL'),
  } as const
  const rawUseTags = String(data.get('useTags') ?? '').trim()
  const useTags = rawUseTags ? rawUseTags.split(',').map(s => s.trim()).filter(Boolean) : []
  const input: CreateAssetRequest = {
    ...meta,
    ...(useTags.length ? { useTags } : {}),
    mediaType: 'UI_MOTION',
    motionKind: mode,
  }
  if (mode === 'IDEA') {
    const idea = MotionIdeaSpecSchema.safeParse({
      trigger: data.get('trigger'), change: data.get('change'), endState: data.get('endState'),
    })
    if (!idea.success) return { error: 'incomplete' } as const
    input.motionIdea = idea.data
    const rawSpecs = String(data.get('specPoints') ?? '').trim()
    const specPoints = rawSpecs ? rawSpecs.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 12) : []
    const askAi = String(data.get('askAi') ?? '').trim()
    const keepTiming = data.get('keepTiming') === 'true' || data.get('keepTiming') === 'on'
    if (specPoints.length || askAi || keepTiming) {
      input.motionParams = {
        ...(specPoints.length && { specPoints }),
        ...(askAi && { askAi }),
        ...(keepTiming && { keepTiming: true }),
      }
    }
  } else {
    try {
      const params = motionParams(data)
      if (params) input.motionParams = params
    } catch { return { error: 'invalidCurve' } as const }
    if (mode === 'CODE') {
      input.motionCode = code
      if (!CreateAssetRequestSchema.safeParse(input).success) return { error: 'invalidCode' } as const
    } else if (!file || !/^video\/(mp4|webm|quicktime)$/.test(file.type) || !recordingInfo(file).success) {
      return { error: 'invalidFile' } as const
    }
  }
  return { input, meta }
}

function Idea({ draft, onPatch }: { draft: ModeDraft; onPatch: (patch: Partial<ModeDraft>) => void }) {
  const c = useMotionCopy()
  return <div className="ms-idea">
    <strong>{c.ideaBadge}</strong>
    {(['trigger', 'change', 'endState'] as const).map((key, i) => (
      <label className="field" key={key}>{c[key]}
        <Textarea
          name={key} required rows={2}
          placeholder={[c.triggerHint, c.changeHint, c.endHint][i]}
          value={draft[key]}
          onChange={e => onPatch({ [key]: e.target.value })}
        />
      </label>
    ))}
  </div>
}

export function MotionStudioWorkbench({ initialMode = 'CODE', userRole = 'MEMBER', onSaved }: MotionStudioProps) {
  const c = useMotionCopy()
  const { locale, t } = useLocale()
  const [mode, setMode] = useState(initialMode)
  const [drafts, setDrafts] = useState<Record<MotionEntryKind, ModeDraft>>(() => ({
    CODE: createInitialDraft('CODE'),
    RECORDING: createInitialDraft('RECORDING'),
    IDEA: createInitialDraft('IDEA'),
  }))
  const [code, changeCode] = useState(() => starter(c.starter))
  const [file, selectFile] = useState<File>()
  const [covers, setCovers] = useState<Record<MotionEntryKind, File | null>>({ CODE: null, RECORDING: null, IDEA: null })
  const [capturingCover, setCapturingCover] = useState(false)
  const [completed, setCompleted] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [keepOpen, setKeepOpen] = useState(false)
  const [specsOpen, setSpecsOpen] = useState(false)
  const [specDraft, setSpecDraft] = useState('')
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)
  const [techniques, setTechniques] = useState<TechniqueDto[]>([])
  const [domains, setDomains] = useState<DomainDto[]>([])
  const [proposeQuery, setProposeQuery] = useState<string | null>(null)
  const [error, setError] = useState<'invalidFile' | 'invalidCurve' | 'invalidCode' | 'incomplete' | 'failed' | 'partial'>()
  const [saved, setSaved] = useState('')
  const upload = useRef<AbortController | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const sandboxCaptureRef = useRef<SandboxCaptureFn | null>(null)

  useEffect(() => () => upload.current?.abort(), [])
  useEffect(() => {
    const controller = new AbortController()
    void captureApi.taxonomy(controller.signal).then(snapshot => {
      if (controller.signal.aborted) return
      setDomains(snapshot.domains)
      setTechniques(snapshot.techniques.filter(row => row.status === 'ACTIVE'))
    }).catch(() => {
      if (!controller.signal.aborted) { setDomains([]); setTechniques([]) }
    })
    return () => controller.abort()
  }, [])

  const draft = drafts[mode]
  function patchDraft(patch: Partial<ModeDraft>, targetMode: MotionEntryKind = mode) {
    setDrafts(prev => ({ ...prev, [targetMode]: { ...prev[targetMode], ...patch } }))
  }

  function applyCodeExtraction() {
    const extracted = extractSpecsFromCode(code)
    patchDraft({
      specPoints: extracted.specPoints,
      askAi: extracted.askAi,
      specsEditedManually: false,
      extractedCodeSnapshot: code,
      ...(extracted.params.durationMs !== undefined ? { durationMs: String(extracted.params.durationMs) } : {}),
      ...(extracted.params.easing ? { easing: extracted.params.easing } : {}),
      ...(extracted.params.spring?.stiffness !== undefined ? { stiffness: String(extracted.params.spring.stiffness) } : {}),
      ...(extracted.params.spring?.damping !== undefined ? { damping: String(extracted.params.spring.damping) } : {}),
      ...(extracted.params.spring?.mass !== undefined ? { mass: String(extracted.params.spring.mass) } : {}),
    }, 'CODE')
    setSpecsOpen(true)
  }

  function requestExtract() {
    if (drafts.CODE.specsEditedManually && (drafts.CODE.specPoints.length > 0 || drafts.CODE.askAi.trim())) {
      setConfirmOverwrite(true)
      return
    }
    applyCodeExtraction()
  }

  const specsStale = mode === 'CODE'
    && draft.extractedCodeSnapshot !== null
    && draft.extractedCodeSnapshot !== code

  function addSpecBullet() {
    const clean = specDraft.trim()
    if (!clean || draft.specPoints.length >= 12) return
    patchDraft({ specPoints: [...draft.specPoints, clean], specsEditedManually: true })
    setSpecDraft('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    data.set('title', draft.title)
    data.set('whySaved', draft.whySaved)
    data.set('spaceType', draft.spaceType)
    data.set('licenseType', draft.licenseType)
    if (draft.useTags.length) data.set('useTags', draft.useTags.join(','))
    if (draft.specPoints.length) data.set('specPoints', draft.specPoints.join('\n'))
    if (draft.askAi.trim()) data.set('askAi', draft.askAi.trim())
    if (draft.keepTiming) data.set('keepTiming', 'true')

    const prepared = prepareMotion(mode, data, code, file)
    if ('error' in prepared) return setError(prepared.error)
    const { input, meta } = prepared
    setError(undefined)
    setSaved('')
    setBusy(true)
    let session = completed
    try {
      if (mode === 'RECORDING' && file) {
        upload.current = new AbortController()
        session ??= await uploadRecording(file, meta, upload.current.signal)
        setCompleted(session)
        input.uploadSessionId = session
      }
      let { asset } = await captureApi.create(CreateAssetRequestSchema.parse(input))
      if (draft.techniqueId) {
        const note = await captureApi.annotate(asset.id, { techniqueId: draft.techniqueId, scopeType: 'WHOLE' })
        asset = { ...asset, annotations: [...asset.annotations, note] }
      }
      let coverFile = mode !== 'RECORDING' ? covers[mode] : null
      if (!coverFile && mode === 'CODE') {
        coverFile = await sandboxCaptureRef.current?.().catch(() => null) ?? null
      }
      if (coverFile) {
        try {
          asset = await captureApi.uploadAndSetCover(asset.id, coverFile)
        } catch {
          // Keep the saved motion asset even if optional cover attachment fails.
        }
      }
      setCompleted(undefined)
      setSaved(asset.code)
      setDrafts(prev => ({ ...prev, [mode]: createInitialDraft(mode) }))
      if (mode === 'RECORDING') selectFile(undefined)
      else setCovers(prev => ({ ...prev, [mode]: null }))
      onSaved?.(asset, { keepOpen })
    } catch { setError(session ? 'partial' : 'failed') }
    finally { setBusy(false) }
  }

  const readySource = mode === 'CODE' ? Boolean(code.trim())
    : mode === 'RECORDING' ? Boolean(file)
    : Boolean(draft.trigger.trim() && draft.change.trim() && draft.endState.trim())
  const readyIntent = Boolean(draft.title.trim() || draft.whySaved.trim())
  const readySpecs = Boolean(draft.techniqueId || draft.specPoints.length || draft.askAi.trim() || draft.easing.trim() || draft.stiffness)
  const readiness = Number(readySource) + Number(readyIntent) + Number(readySpecs)
  const specCount = draft.specPoints.length + (draft.askAi.trim() ? 1 : 0) + (draft.keepTiming ? 1 : 0)

  return (
    <>
      <form
        ref={formRef}
        className="ms-studio"
        onSubmit={submit}
        aria-busy={busy}
        onInput={() => { setError(undefined); setSaved('') }}
        onKeyDown={e => {
          if (proposeQuery !== null || confirmOverwrite) return
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy) {
            e.preventDefault()
            e.stopPropagation()
            formRef.current?.requestSubmit()
          }
        }}
      >
        <div className="ms-body" inert={busy}>
          <div className="ms-tabs" role="group" aria-label={c.entry}>
            {MotionEntryKindSchema.options.map(kind => {
              const Icon = icons[kind]
              return <button type="button" key={kind} aria-pressed={mode === kind} disabled={!!completed}
                onClick={() => { setMode(kind); setError(undefined); setSaved('') }}><Icon />{c[kind]}</button>
            })}
          </div>
          <div className="ms-layout">
            <div className="ms-source">
              {mode === 'CODE' && <CodePane code={code} change={changeCode} onExtract={requestExtract} captureRef={sandboxCaptureRef} />}
              <fieldset hidden={mode !== 'RECORDING'} disabled={mode !== 'RECORDING' || !!completed}>
                <Recording
                  file={file}
                  select={next => {
                    selectFile(next)
                    if (next && !drafts.RECORDING.titleEdited) {
                      patchDraft({ title: deriveAutoTitle(next) }, 'RECORDING')
                    }
                  }}
                  active={mode === 'RECORDING'}
                />
              </fieldset>
              <div hidden={mode !== 'IDEA'}>
                <fieldset disabled={mode !== 'IDEA'}>
                  <Idea draft={drafts.IDEA} onPatch={p => patchDraft(p, 'IDEA')} />
                </fieldset>
              </div>
              {mode !== 'IDEA' && <Parameters key={mode} draft={draft} onPatch={p => patchDraft(p)} />}
            </div>

            <div className="capture-inspector">
              <div className="capture-scroll">
                <input
                  type="text"
                  name="title"
                  className="capture-title-input"
                  aria-label={c.title}
                  placeholder={c.titleHint}
                  value={draft.title}
                  onChange={e => patchDraft({ title: e.target.value, titleEdited: true })}
                />

                <label className="field">
                  {c.why}
                  <Textarea
                    name="whySaved"
                    rows={3}
                    placeholder={c.whyHint}
                    value={draft.whySaved}
                    onChange={e => patchDraft({ whySaved: e.target.value })}
                  />
                </label>

                {mode !== 'RECORDING' && (
                  <CoverPicker
                    compact
                    file={covers[mode]}
                    onChangeFile={next => setCovers(prev => ({ ...prev, [mode]: next }))}
                    onCaptureFrame={mode === 'CODE' ? () => {
                      if (capturingCover || busy) return
                      setCapturingCover(true)
                      void sandboxCaptureRef.current?.().then(captured => {
                        if (captured) setCovers(prev => ({ ...prev, CODE: captured }))
                      }).catch(() => {}).finally(() => setCapturingCover(false))
                    } : undefined}
                    capturing={capturingCover}
                    autoHint={mode === 'CODE'
                      ? (locale === 'en' ? 'Auto-captured from live preview on save, or upload/paste your own.' : '保存时将自动从预览截取封面，也可手动上传或截取当前帧')
                      : undefined}
                    disabled={busy}
                    enableGlobalPaste={!busy && proposeQuery === null && !confirmOverwrite}
                  />
                )}

                <div className="field">
                  <label>{c.technique}</label>
                  <TechniquePicker
                    techniques={techniques}
                    domains={domains}
                    value={draft.techniqueId}
                    disabled={busy}
                    onChange={techniqueId => patchDraft({ techniqueId })}
                    onPropose={q => setProposeQuery(q)}
                  />
                </div>

                <div className="field">
                  <label>{c.whenToUse}</label>
                  <div className="capture-cues">
                    {usePresets.map(preset => {
                      const active = draft.useTags.includes(preset.slug)
                      return (
                        <button
                          key={preset.slug}
                          type="button"
                          className="capture-cue"
                          aria-pressed={active}
                          onClick={() => patchDraft({
                            useTags: active ? draft.useTags.filter(x => x !== preset.slug) : [...draft.useTags, preset.slug],
                          })}
                        >
                          {locale === 'en' ? preset.en : preset.zh}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {specsStale && (
                  <div className="ms-stale-bar" role="status">
                    <span>{c.staleSpecs}</span>
                    <Button size="sm" variant="ghost" onClick={requestExtract}>{c.reExtractCode}</Button>
                  </div>
                )}

                <div className="capture-card">
                  <button
                    type="button"
                    className="capture-card-hd"
                    aria-expanded={specsOpen}
                    onClick={() => setSpecsOpen(v => !v)}
                  >
                    <Sparkles style={{ width: 14, height: 14, color: 'var(--brand-fg)' }} />
                    <span>{c.specsGuide}</span>
                    {specsStale ? (
                      <span className="capture-card-badge warn">!</span>
                    ) : specCount > 0 ? (
                      <span className="capture-card-badge">{specCount}</span>
                    ) : null}
                    <ChevronDown style={{ width: 14, height: 14, transform: specsOpen ? 'rotate(180deg)' : undefined, transition: 'transform .16s var(--ease-out)' }} />
                  </button>
                  {specsOpen && (
                    <div className="capture-card-body">
                      {mode === 'CODE' && (
                        <Button size="sm" variant="secondary" onClick={requestExtract}>
                          <Wand2 />{c.extractCode}
                        </Button>
                      )}
                      {draft.specPoints.length > 0 && (
                        <div className="capture-spec-list">
                          {draft.specPoints.map((bullet, idx) => (
                            <div key={idx} className="capture-spec-item">
                              <span>• {bullet}</span>
                              <button
                                type="button"
                                aria-label="Remove spec"
                                onClick={() => patchDraft({
                                  specPoints: draft.specPoints.filter((_, i) => i !== idx),
                                  specsEditedManually: true,
                                })}
                              >
                                <X style={{ width: 12, height: 12 }} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <Input
                        value={specDraft}
                        placeholder={c.specsPlaceholder}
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
                        {c.askAi}
                        <Input
                          value={draft.askAi}
                          placeholder={c.askAiHint}
                          onChange={e => patchDraft({ askAi: e.target.value, specsEditedManually: true })}
                        />
                      </label>
                      <label className="capture-check">
                        <input
                          type="checkbox"
                          checked={draft.keepTiming}
                          onChange={e => patchDraft({ keepTiming: e.target.checked })}
                        />
                        <span>{c.keepTiming}</span>
                      </label>
                    </div>
                  )}
                </div>

                {error && <p className="error" role="alert">{error === 'failed' ? t('request_failed') : c[error]}</p>}
                {saved && <p role="status">{c.saved} · {saved}</p>}
              </div>

              <div className="capture-foot">
                <div className="capture-foot-meta">
                  <label className="field">
                    {c.destination}
                    <Select
                      name="spaceType"
                      value={draft.spaceType}
                      onChange={e => patchDraft({ spaceType: e.target.value === 'TEAM_PUBLIC' ? 'TEAM_PUBLIC' : 'PERSONAL_DRAFT' })}
                    >
                      <option value="PERSONAL_DRAFT">{c.draft}</option>
                      <option value="TEAM_PUBLIC">{c.team}</option>
                    </Select>
                  </label>
                  <LicenseSelect value={draft.licenseType} onChange={licenseType => patchDraft({ licenseType })} disabled={busy} />
                </div>
                <div className="capture-foot-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <LicenseBadge license={draft.licenseType} />
                    <span className="capture-dots" title={c.readiness(readiness)} aria-label={c.readiness(readiness)}>
                      <span className="capture-dot" data-on={readySource} />
                      <span className="capture-dot" data-on={readyIntent} />
                      <span className="capture-dot" data-on={readySpecs} />
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <label className="capture-check">
                      <input type="checkbox" checked={keepOpen} onChange={e => setKeepOpen(e.target.checked)} />
                      <span>{c.keepOpen}</span>
                    </label>
                    <Button type="submit" variant="primary" disabled={busy}>
                      {busy ? c.saving : completed ? t('retry') : mode === 'IDEA' ? c.saveNote : c.save}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={confirmOverwrite}
        title={c.overwriteTitle}
        description={c.overwriteDesc}
        confirmLabel={c.overwriteConfirm}
        tone="warning"
        onConfirm={() => { setConfirmOverwrite(false); applyCodeExtraction() }}
        onClose={() => setConfirmOverwrite(false)}
      />

      {proposeQuery !== null && (
        <ProposeTechniqueDialog
          open
          domains={domains}
          techniques={techniques}
          role={userRole}
          context={{
            initialQuery: proposeQuery,
            whySaved: draft.whySaved.trim() || null,
          }}
          layer="elevated"
          onClose={() => setProposeQuery(null)}
          onUseExisting={tech => {
            patchDraft({ techniqueId: tech.id })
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
