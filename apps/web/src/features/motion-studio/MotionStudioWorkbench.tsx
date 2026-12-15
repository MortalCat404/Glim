import {
  CreateAssetRequestSchema, LicenseTypeSchema, MotionEntryKindSchema, MotionIdeaSpecSchema,
  type AssetDto, type CreateAssetRequest, type MotionEntryKind,
} from '@glim/contracts'
import { Braces, Clapperboard, Lightbulb, Play, RotateCcw } from 'lucide-react'
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { MotionSandbox, validateSandboxOrigin } from '../../components/sandbox/index.js'
import { Button } from '../../components/ui/Button.js'
import { useLocale } from '../../i18n/locale.js'
import { useTheme } from '../../styles/theme.js'
import { captureApi } from '../capture/api.js'
import { useMotionCopy } from './copy.js'
import { MotionCodeEditor } from './MotionCodeEditor.js'
import { curvePoints, motionParams, presets, recordingInfo, uploadRecording } from './recording.js'
import './studio.css'

export interface MotionStudioProps {
  initialMode?: MotionEntryKind
  onSaved?: (asset: AssetDto) => void
}

const icons = { CODE: Braces, RECORDING: Clapperboard, IDEA: Lightbulb }
const licenses = { INTERNAL_ORIGINAL: 'internal_original', COMMERCIAL: 'commercial',
  EXTERNAL_INSPIRATION: 'external_inspiration', CONFIDENTIAL: 'confidential' } as const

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

function CodePane({ code, change }: { code: string; change: (value: string) => void }) {
  const c = useMotionCopy()
  const { t } = useLocale()
  const { theme } = useTheme()
  const sandboxOrigin = import.meta.env.VITE_SANDBOX_ORIGIN ?? null
  const sandbox = validateSandboxOrigin(typeof window === 'undefined' ? '' : window.location.origin, sandboxOrigin)
  const [preview, setPreview] = useState(code)
  const [revision, reload] = useState(0)
  const [failed, setFailed] = useState(false)
  const stack = useSyncExternalStore(watchWidth, () => window.matchMedia(narrow).matches, () => false)
  useEffect(() => {
    if (preview === code) return
    const timer = setTimeout(() => { setPreview(code); setFailed(false) }, 350)
    return () => clearTimeout(timer)
  }, [code, preview])
  function run(source: string) {
    setPreview(source)
    setFailed(false)
    reload(n => n + 1)
  }
  const templates = starterTemplates(c.starter)
  const [tpl, setTpl] = useState<keyof typeof templates>('spring')
  return <>
    <div className="ms-toolbar">
      <span>React · TSX</span>
      <select aria-label={c.template} className="input ms-tpl-select" value={tpl}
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
      </select>
      <Button size="sm" variant="ghost" onClick={() => {
        const value = templates[tpl]
        change(value)
        run(value)
      }}><RotateCcw />{c.reset}</Button>
      <Button size="sm" onClick={() => run(code)}><Play />{c.run}</Button>
    </div>
    <div className="ms-split">
      <Group orientation={stack ? 'vertical' : 'horizontal'}>
        <Panel defaultSize="54%" minSize="27%"><MotionCodeEditor value={code} onChange={change} /></Panel>
        <Separator className="ms-handle" aria-label={c.preview} />
        <Panel minSize="27%">
          <section className="ms-preview" aria-label={c.preview}>
            <strong>{c.preview}</strong>
            {!sandbox.enabled && <p>{t('sandbox_hint')}</p>}
            <MotionSandbox key={revision} mode="immediate" motionKind="CODE" motionCode={preview} theme={theme}
              sandboxOrigin={sandboxOrigin}
              onEvent={event => setFailed(event.type !== 'rendered')} />
            {failed && <p className="error" role="alert">{c.previewError}</p>}
          </section>
        </Panel>
      </Group>
    </div>
  </>
}

function Parameters({ recording }: { recording: boolean }) {
  const c = useMotionCopy()
  const list = useId()
  const [easing, setEasing] = useState(recording ? 'ease-out' : '')
  const points = curvePoints(easing.trim())
  return <fieldset className="ms-params">
    <legend>{c.curves} · {c.optional}</legend>
    <label className="field">{c.duration}
      <input className="input" type="number" name="durationMs" min="0" step="1" placeholder="320" />
    </label>
    <label className="field ms-easing">{c.easing}
      <input className="input" list={list} name="easing" placeholder="cubic-bezier(0.2, 0, 0, 1)"
        value={easing} onChange={e => setEasing(e.target.value)} aria-invalid={!!easing && !points} />
      <datalist id={list}>{Object.keys(presets).map(p => <option key={p} value={p} />)}
        <option value="cubic-bezier(0.2, 0, 0, 1)">{c.custom}</option>
      </datalist>
      {points && <svg aria-hidden="true" viewBox="0 0 40 24" fill="none" stroke="currentColor">
        <path opacity=".3" d="M2 2V22H38" />
        <path strokeWidth="2" d={`M2 22C${points.map((n, i) => i % 2 ? 22 - 20 * n : 2 + 36 * n).join(' ')} 38 2`} />
      </svg>}
    </label>
    {(['stiffness', 'damping', 'mass'] as const).map((key, i) =>
      <label className="field" key={key}>{c[key]}
        <input className="input" type="number" name={key} min="0" step="any" placeholder={['380', '18', '1'][i]} />
      </label>)}
  </fieldset>
}

function Recording({ file, select, active }: {
  file: File | undefined; select: (file: File | undefined) => void; active: boolean
}) {
  const c = useMotionCopy()
  const [source, setSource] = useState('')
  useEffect(() => {
    if (!active || !file) return
    const url = URL.createObjectURL(file)
    setSource(url)
    return () => URL.revokeObjectURL(url)
  }, [file, active])
  return <div className="ms-recording">
    <label className="field">{c.recording} · MP4 / MOV / WebM
      <input type="file" accept="video/mp4,video/webm,video/quicktime"
        onChange={e => select(e.target.files?.[0])} />
    </label>
    {active && file && source && <video src={source} playsInline controls preload="metadata" />}
  </div>
}

export function prepareMotion(mode: MotionEntryKind, data: FormData, code: string, file?: File) {
  const meta = {
    title: String(data.get('title') ?? '').trim() || null,
    whySaved: String(data.get('whySaved') ?? '').trim() || null,
    spaceType: data.get('spaceType') === 'TEAM_PUBLIC' ? 'TEAM_PUBLIC' : 'PERSONAL_DRAFT',
    licenseType: LicenseTypeSchema.parse(data.get('licenseType') ?? 'INTERNAL_ORIGINAL'),
  } as const
  const input: CreateAssetRequest = { ...meta, mediaType: 'UI_MOTION', motionKind: mode }
  if (mode === 'IDEA') {
    const idea = MotionIdeaSpecSchema.safeParse({
      trigger: data.get('trigger'), change: data.get('change'), endState: data.get('endState'),
    })
    if (!idea.success) return { error: 'incomplete' } as const
    input.motionIdea = idea.data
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

function Idea() {
  const c = useMotionCopy()
  return <div className="ms-idea">
    <strong>{c.ideaBadge}</strong>
    {(['trigger', 'change', 'endState'] as const).map((key, i) =>
      <label className="field" key={key}>{c[key]}
        <textarea className="input" name={key} required rows={2}
          placeholder={[c.triggerHint, c.changeHint, c.endHint][i]} />
      </label>)}
  </div>
}

export function MotionStudioWorkbench({ initialMode = 'CODE', onSaved }: MotionStudioProps) {
  const c = useMotionCopy()
  const { t } = useLocale()
  const [mode, setMode] = useState(initialMode)
  const [code, change] = useState(() => starter(c.starter))
  const [file, select] = useState<File>()
  const [completed, setCompleted] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'invalidFile' | 'invalidCurve' | 'invalidCode' | 'incomplete' | 'failed' | 'partial'>()
  const [saved, setSaved] = useState('')
  const upload = useRef<AbortController | null>(null)
  useEffect(() => () => upload.current?.abort(), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    const draft = prepareMotion(mode, data, code, file)
    if ('error' in draft) return setError(draft.error)
    const { input, meta } = draft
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
      const { asset } = await captureApi.create(CreateAssetRequestSchema.parse(input))
      setCompleted(undefined)
      setSaved(asset.code)
      form.reset()
      select(undefined)
      onSaved?.(asset)
    } catch { setError(session ? 'partial' : 'failed') }
    finally { setBusy(false) }
  }

  return <form className="ms-studio" onSubmit={submit} aria-busy={busy}
    onInput={() => { setError(undefined); setSaved('') }}>
    <fieldset disabled={busy} inert={busy}>
      <div className="ms-tabs" role="group" aria-label={c.entry}>
        {MotionEntryKindSchema.options.map(kind => {
          const Icon = icons[kind]
          return <button type="button" key={kind} aria-pressed={mode === kind} disabled={!!completed}
            onClick={() => { setMode(kind); setError(undefined); setSaved('') }}><Icon />{c[kind]}</button>
        })}
      </div>
      <div className="ms-layout">
        <div className="ms-source">
          {mode === 'CODE' && <CodePane code={code} change={change} />}
          <fieldset hidden={mode !== 'RECORDING'} disabled={mode !== 'RECORDING' || !!completed}>
            <Recording file={file} select={select} active={mode === 'RECORDING'} />
          </fieldset>
          <div hidden={mode !== 'IDEA'}><fieldset disabled={mode !== 'IDEA'}><Idea /></fieldset></div>
          {mode !== 'IDEA' && <Parameters key={mode} recording={mode === 'RECORDING'} />}
        </div>
        <div className="ms-meta">
          <label className="field">{c.title}<input className="input" name="title" placeholder={c.titleHint} /></label>
          <label className="field">{c.why}
            <textarea className="input" name="whySaved" rows={3} placeholder={c.whyHint} />
          </label>
          <label className="field">{c.license}
            <select className="input" name="licenseType" defaultValue="INTERNAL_ORIGINAL">
              {LicenseTypeSchema.options.map(license => <option key={license} value={license}>{t(licenses[license])}</option>)}
            </select>
          </label>
          <label className="field">{c.destination}
            <select className="input" name="spaceType" defaultValue="PERSONAL_DRAFT">
              <option value="PERSONAL_DRAFT">{c.draft}</option><option value="TEAM_PUBLIC">{c.team}</option>
            </select>
          </label>
          {error && <p className="error" role="alert">{error === 'failed' ? t('request_failed') : c[error]}</p>}
          {saved && <p role="status">{c.saved} · {saved}</p>}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? c.saving : completed ? t('retry') : mode === 'IDEA' ? c.saveNote : c.save}
          </Button>
        </div>
      </div>
    </fieldset>
  </form>
}
