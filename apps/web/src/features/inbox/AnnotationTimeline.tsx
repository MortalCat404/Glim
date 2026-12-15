import {
  CreateAnnotationRequestSchema, type AnnotationDto, type AnnotationScopeType, type CreateAnnotationRequest, type TechniqueDto,
} from '@glim/contracts'
import { Check, Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button.js'
import { useLocale } from '../../i18n/locale.js'
import type { InboxItem } from './api.js'
import { useInboxCopy } from './copy.js'
import { snapRange } from './snapping.js'

interface TimelineProps {
  asset: InboxItem
  techniques: TechniqueDto[]
  thresholdMs?: number
  disabled?: boolean
  onSeek: (ms: number) => void
  onConfirm: (note: AnnotationDto) => void
  onReject: (note: AnnotationDto) => void
  onEdit: (note: AnnotationDto, patch: CreateAnnotationRequest) => Promise<boolean>
  onDelete: (note: AnnotationDto) => Promise<boolean>
  onAdd: (note: CreateAnnotationRequest) => Promise<boolean>
}

export function AnnotationTimeline({ asset, techniques, thresholdMs = 300, disabled, onSeek,
  onConfirm, onReject, onAdd, onEdit, onDelete }: TimelineProps) {
  const t = useInboxCopy()
  const { locale } = useLocale()
  const [editing, setEditing] = useState<AnnotationDto>()
  const [scope, setScope] = useState<AnnotationScopeType>(asset.durationMs ? 'TIME_RANGE' : 'WHOLE')
  const [snapping, setSnapping] = useState(true)
  const [invalid, setInvalid] = useState(false)
  function startEdit(note?: AnnotationDto) {
    setEditing(note)
    setScope(note?.scopeType ?? (asset.durationMs ? 'TIME_RANGE' : 'WHOLE'))
    setSnapping(!note)
    setInvalid(false)
  }
  const name = (technique: TechniqueDto) => locale === 'zh-CN' ? technique.nameZh : technique.nameEn
  const labels = new Map(techniques.map(row => [row.id, name(row)]))
  const duration = asset.durationMs || Math.max(1, ...asset.annotations.map(n => n.endMs ?? 0))
  const cuts = asset.shotsMs.filter(n => !asset.durationMs || n <= asset.durationMs)
  const timed = scope === 'TIME_RANGE'
  const percent = (ms: number) => Math.min(100, ms / duration * 100) + '%'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const number = (key: string) => Number(data.get(key))
    const range = snapRange(number('start'), number('end'), snapping ? cuts : [], thresholdMs)
    const region = { ...editing?.region, x: number('x') / 100, y: number('y') / 100,
      width: number('width') / 100, height: number('height') / 100 }
    const result = CreateAnnotationRequestSchema.safeParse({
      techniqueId: data.get('technique'), scopeType: scope, note: String(data.get('note')).trim() || null,
      ...(timed && range), ...(scope === 'REGION' && { region }),
    })
    if (!result.success || (timed && (number('start') >= number('end') ||
      (asset.durationMs && range.endMs > asset.durationMs))) ||
      (scope === 'REGION' && (region.x + region.width > 1 || region.y + region.height > 1))) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    if (editing) {
      if (await onEdit(editing, result.data)) startEdit()
    } else if (await onAdd(result.data)) {
      const field = form.elements.namedItem('note') as HTMLInputElement
      field.value = ''
    }
  }

  return <section className="inbox-timeline" aria-label={t.notes}>
    <header><h2>{t.notes} <span>{asset.annotations.length}</span></h2><small>{t.annotationsHint}</small></header>
    <div className="inbox-lanes">
      {asset.annotations.map(note => {
        const suggested = note.state === 'AI'
        const start = note.startMs ?? 0
        const label = labels.get(note.techniqueId) ?? note.note ?? note.techniqueId
        return <div className="inbox-lane" key={note.id} data-state={note.state}>
          <div className="inbox-lane-info">
            <strong>{label}</strong>
            <span>{note.region ? note.region.label || t.region : note.startMs == null ? t.whole :
              `${start}–${note.endMs} ms`}</span>
            {note.note && label !== note.note && <p>{note.note}</p>}
          </div>
          <button type="button" className="inbox-track" onClick={() => onSeek(start)} aria-label={label}>
            {cuts.map((cut, i) => <i key={i} style={{ left: percent(cut) }} />)}
            <span style={{ left: percent(start), width: percent((note.endMs ?? duration) - start),
              borderStyle: suggested ? 'dashed' : 'solid' }} />
          </button>
          <div className="inbox-actions">
            <Button size="sm" disabled={disabled} aria-pressed={editing?.id === note.id}
              onClick={() => startEdit(note)}>{t.edit}</Button>
            <Button size="sm" variant="danger" disabled={disabled} onClick={async () => {
              if (await onDelete(note) && editing?.id === note.id) startEdit()
            }}>{t.remove}</Button>
            {suggested ? <>
              <Button size="sm" disabled={disabled || editing?.id === note.id} onClick={() => onConfirm(note)}><Check />{t.confirm}</Button>
              <Button size="sm" variant="ghost" disabled={disabled || editing?.id === note.id} onClick={() => onReject(note)}><X />{t.reject}</Button>
            </> : <span className="inbox-confirmed"><Check />{t.confirmed}</span>}
          </div>
        </div>
      })}
    </div>
    <form key={editing?.id ?? 'new'} onSubmit={e => void submit(e)}>
      <fieldset disabled={disabled}>
        <select name="technique" required defaultValue={editing?.techniqueId ?? ''} className="input" aria-label={t.technique}>
          <option value="" disabled>{techniques.length ? t.technique : t.unavailable}</option>
          {editing && !labels.has(editing.techniqueId) && <option value={editing.techniqueId}>{editing.techniqueId}</option>}
          {techniques.map(row => <option value={row.id} key={row.id}>{name(row)}</option>)}
        </select>
        <select className="input" value={scope} aria-label={t.notes}
          onChange={e => { setScope(e.target.value as AnnotationScopeType); setInvalid(false) }}>
          <option value="WHOLE">{t.whole}</option><option value="TIME_RANGE">{t.range}</option>
          <option value="REGION">{t.region}</option>
        </select>
        {timed && <>
          <label>{t.start}<input className="input" required type="number" min={0} max={asset.durationMs ?? undefined}
            defaultValue={editing?.startMs ?? 0} name="start" /></label>
          <label>{t.end}<input className="input" required type="number" min={1} max={asset.durationMs ?? undefined}
            defaultValue={editing?.endMs ?? (asset.durationMs || 1000)} name="end" /></label>
          {!!cuts.length && <label className="inbox-check">
            <input type="checkbox" checked={snapping} onChange={e => setSnapping(e.target.checked)} />
            {t.cuts} ±{thresholdMs} ms
          </label>}
        </>}
        {scope === 'REGION' && ([
          ['x', t.left, 0], ['y', t.top, 0], ['width', t.width, 50], ['height', t.height, 50],
        ] as const).map(([key, label, initial]) =>
          <label key={key}>{label} %<input className="input" type="number" min={initial ? 1 : 0} max={100}
            name={key} required step="any" defaultValue={editing?.region ? editing.region[key] * 100 : initial} /></label>)}
        <input className="input" name="note" defaultValue={editing?.note ?? ''} placeholder={t.note} aria-label={t.note} />
        {editing ? <>
          <Button type="submit" variant="primary">{t.apply}</Button>
          <Button onClick={() => startEdit()}>{t.cancel}</Button>
        </> : <Button type="submit" disabled={!techniques.length}><Plus />{timed ? t.segment : t.add}</Button>}
      </fieldset>
      {invalid && <p className="error" role="alert">{t.invalid}</p>}
    </form>
  </section>
}
