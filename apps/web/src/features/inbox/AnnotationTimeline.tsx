import {
  CreateAnnotationRequestSchema, type AnnotationDto, type AnnotationScopeType, type CreateAnnotationRequest,
  type DomainDto, type TechniqueDto,
} from '@glim/contracts'
import { Check, Pencil, Plus, Scissors, Trash2, X } from 'lucide-react'
import { useContext, useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Select } from '../../components/ui/Select.js'
import { useLocale } from '../../i18n/locale.js'
import { AppShellContext } from '../../layouts/AppShell.js'
import { ProposeTechniqueDialog, TechniquePicker } from '../taxonomy/index.js'
import type { InboxItem } from './api.js'
import { useInboxCopy } from './copy.js'
import { snapRange } from './snapping.js'

export interface DraftTimeRange {
  startMs: number
  endMs: number
}

interface TimelineProps {
  asset: InboxItem
  techniques: TechniqueDto[]
  domains?: DomainDto[]
  currentTimeMs?: number
  draftRange?: DraftTimeRange | null
  onDraftRangeChange?: (range: DraftTimeRange | null) => void
  thresholdMs?: number
  disabled?: boolean
  onSeek: (ms: number) => void
  onConfirm: (note: AnnotationDto) => void
  onReject: (note: AnnotationDto) => void
  onEdit: (note: AnnotationDto, patch: CreateAnnotationRequest) => Promise<boolean>
  onDelete: (note: AnnotationDto) => Promise<boolean>
  onAdd: (note: CreateAnnotationRequest) => Promise<boolean>
}

function fmtClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function fmtSec(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(1)
}

export function AnnotationTimeline({
  asset,
  techniques,
  domains = [],
  currentTimeMs = 0,
  draftRange = null,
  onDraftRangeChange,
  thresholdMs = 300,
  disabled,
  onSeek,
  onConfirm,
  onReject,
  onAdd,
  onEdit,
  onDelete,
}: TimelineProps) {
  const t = useInboxCopy()
  const { locale } = useLocale()
  const shell = useContext(AppShellContext)
  const isVideo = asset.mediaType === 'VIDEO'
  const [editing, setEditing] = useState<AnnotationDto>()
  const [composerOpen, setComposerOpen] = useState(false)
  const [selectedTechId, setSelectedTechId] = useState('')
  const [proposeQuery, setProposeQuery] = useState<string | null>(null)
  const [scope, setScope] = useState<AnnotationScopeType>(asset.durationMs ? 'TIME_RANGE' : 'WHOLE')
  const [snapping, setSnapping] = useState(true)
  const [invalid, setInvalid] = useState(false)
  const [localDrag, setLocalDrag] = useState<DraftTimeRange | null>(null)
  const dragOriginRef = useRef<number | null>(null)
  const trackRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (draftRange) {
      setEditing(undefined)
      setSelectedTechId('')
      setScope('TIME_RANGE')
      setComposerOpen(true)
      setInvalid(false)
    }
  }, [draftRange?.startMs, draftRange?.endMs])

  function startEdit(note?: AnnotationDto) {
    setEditing(note)
    setSelectedTechId(note?.techniqueId ?? '')
    setScope(note?.scopeType ?? (asset.durationMs ? 'TIME_RANGE' : 'WHOLE'))
    setSnapping(!note)
    setInvalid(false)
    setComposerOpen(Boolean(note))
    if (!note) onDraftRangeChange?.(null)
  }

  function openNewComposer() {
    if (composerOpen && !editing) {
      setComposerOpen(false)
      onDraftRangeChange?.(null)
      return
    }
    setEditing(undefined)
    setSelectedTechId('')
    setScope(asset.durationMs ? 'TIME_RANGE' : 'WHOLE')
    setSnapping(true)
    setInvalid(false)
    setComposerOpen(true)
  }

  const techName = (technique: TechniqueDto) => locale === 'zh-CN' ? technique.nameZh : technique.nameEn
  const domainName = (domain: DomainDto) => locale === 'zh-CN' ? domain.nameZh : domain.nameEn
  const domainById = new Map(domains.map(row => [row.id, domainName(row)]))
  const techById = new Map(techniques.map(row => [row.id, row]))

  const timedNotes = asset.annotations.filter(n => n.startMs != null && n.endMs != null)
  const showTrack = isVideo || Boolean(asset.durationMs) || timedNotes.length > 0
  const duration = asset.durationMs || Math.max(1000, ...timedNotes.map(n => n.endMs ?? 0))
  const cuts = asset.shotsMs.filter(n => !asset.durationMs || n <= asset.durationMs)
  const timed = scope === 'TIME_RANGE'
  const percent = (ms: number) => `${Math.max(0, Math.min(100, (ms / duration) * 100)).toFixed(3)}%`
  const activeDraft = localDrag ?? draftRange

  function msAtPointer(clientX: number): number {
    const el = trackRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return 0
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return Math.round(ratio * duration)
  }

  function onTrackPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (disabled || (event.target as HTMLElement).closest('button')) return
    const ms = msAtPointer(event.clientX)
    dragOriginRef.current = ms
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setLocalDrag({ startMs: ms, endMs: ms })
  }

  function onTrackPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragOriginRef.current === null) return
    const ms = msAtPointer(event.clientX)
    const startMs = Math.min(dragOriginRef.current, ms)
    const endMs = Math.max(dragOriginRef.current, ms)
    setLocalDrag({ startMs, endMs })
  }

  function onTrackPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (dragOriginRef.current === null) return
    const origin = dragOriginRef.current
    dragOriginRef.current = null
    const endRaw = msAtPointer(event.clientX)
    const startMs = Math.min(origin, endRaw)
    const endMs = Math.max(origin, endRaw)
    setLocalDrag(null)
    if (endMs - startMs < Math.max(150, duration * 0.015)) {
      onSeek(startMs)
      return
    }
    const snapped = snapRange(startMs, endMs, snapping ? cuts : [], thresholdMs)
    const clampedEnd = asset.durationMs ? Math.min(asset.durationMs, snapped.endMs) : snapped.endMs
    if (clampedEnd > snapped.startMs) {
      onDraftRangeChange?.({ startMs: snapped.startMs, endMs: clampedEnd })
      onSeek(snapped.startMs)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const number = (key: string) => Number(data.get(key))
    const range = snapRange(number('start'), number('end'), snapping ? cuts : [], thresholdMs)
    const region = {
      ...editing?.region,
      x: number('x') / 100,
      y: number('y') / 100,
      width: number('width') / 100,
      height: number('height') / 100,
    }
    const result = CreateAnnotationRequestSchema.safeParse({
      techniqueId: data.get('technique'),
      scopeType: scope,
      note: String(data.get('note')).trim() || null,
      ...(timed && range),
      ...(scope === 'REGION' && { region }),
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
      const field = form.elements.namedItem('note') as HTMLInputElement | null
      if (field) field.value = ''
      setComposerOpen(false)
      onDraftRangeChange?.(null)
    }
  }

  async function handleDelete(note: AnnotationDto) {
    if (await onDelete(note) && editing?.id === note.id) startEdit()
  }

  const formKey = editing?.id ?? (draftRange ? `draft-${draftRange.startMs}-${draftRange.endMs}` : 'new')
  const ticks = [0, 0.25, 0.5, 0.75, 1]

  return (
    <div className="inbox-annotations">
      {showTrack && (
        <div className="inbox-tl-wrap">
          {isVideo && (
            <div className="inbox-tl-tip">
              <Scissors aria-hidden="true" />
              <span>
                {t.timelineTipPre} <kbd>I</kbd> / <kbd>O</kbd> {t.timelineTipPost}
              </span>
            </div>
          )}
          <div className="inbox-tl" aria-label={t.notes}>
            {ticks.map(fraction => (
              <span
                key={fraction}
                className="inbox-tl-tick"
                style={{
                  left: `${fraction * 100}%`,
                  transform: fraction === 1 ? 'translateX(-100%)' : fraction === 0 ? 'none' : 'translateX(-50%)',
                }}
              >
                {fmtClock(duration * fraction)}
              </span>
            ))}
            <div
              ref={trackRef}
              className="inbox-tl-track"
              onPointerDown={onTrackPointerDown}
              onPointerMove={onTrackPointerMove}
              onPointerUp={onTrackPointerUp}
            >
              {cuts.map((cut, idx) => (
                <i className="inbox-tl-shot" key={idx} style={{ left: percent(cut) }} aria-hidden="true" />
              ))}
              {timedNotes.map(note => {
                const suggested = note.state === 'AI'
                const start = note.startMs ?? 0
                const end = note.endMs ?? duration
                const tech = techById.get(note.techniqueId)
                const label = tech ? techName(tech) : (note.note ?? note.techniqueId)
                return (
                  <button
                    key={note.id}
                    type="button"
                    className={suggested ? 'inbox-tl-segm ai' : 'inbox-tl-segm'}
                    style={{
                      left: percent(start),
                      width: percent(Math.max(1, end - start)),
                      borderStyle: suggested ? 'dashed' : 'solid',
                    }}
                    title={`${fmtSec(start)}–${fmtSec(end)}s ${label}`}
                    aria-label={label}
                    onClick={() => onSeek(start)}
                  />
                )
              })}
              {activeDraft && activeDraft.endMs > activeDraft.startMs && (
                <div
                  className="inbox-tl-segm draft"
                  style={{
                    left: percent(activeDraft.startMs),
                    width: percent(activeDraft.endMs - activeDraft.startMs),
                  }}
                />
              )}
            </div>
            {timedNotes.map(note => {
              const suggested = note.state === 'AI'
              const start = note.startMs ?? 0
              const tech = techById.get(note.techniqueId)
              const label = tech ? techName(tech) : (note.note ?? note.techniqueId)
              return (
                <span
                  key={note.id}
                  className={suggested ? 'inbox-tl-lab ai' : 'inbox-tl-lab'}
                  style={{ left: percent(start) }}
                >
                  {label}{suggested ? ' ?' : ''}
                </span>
              )
            })}
            {isVideo && (
              <div className="inbox-tl-ph" style={{ left: percent(currentTimeMs) }} aria-hidden="true" />
            )}
          </div>
        </div>
      )}

      <section className="inbox-dsec" aria-label={t.notes}>
        <div className="inbox-dsec-head">
          <div className="inbox-dsec-title">
            <h2>{t.notes}</h2>
            <span className="inbox-dsec-hint">{t.annotationsHint}</span>
          </div>
          <Button type="button" variant="ghost" size="sm" disabled={disabled || !techniques.length}
            onClick={openNewComposer}>
            <Plus />{isVideo ? t.segment : t.addWhole}
          </Button>
        </div>

        <div className="inbox-ann-list">
          {asset.annotations.length === 0 ? (
            <p className="inbox-ann-empty">{t.noAnnotations}</p>
          ) : asset.annotations.map(note => {
            const suggested = note.state === 'AI'
            const start = note.startMs ?? 0
            const tech = techById.get(note.techniqueId)
            const label = tech ? techName(tech) : (note.note ?? note.techniqueId)
            const domLabel = tech ? domainById.get(tech.domainId) : undefined
            const timeText = note.startMs != null && note.endMs != null
              ? `${fmtSec(note.startMs)}–${fmtSec(note.endMs)}s`
              : (note.region ? (note.region.label || t.region) : t.whole)
            const isEditing = editing?.id === note.id
            return (
              <div
                className={suggested ? 'inbox-ann ai' : 'inbox-ann'}
                key={note.id}
                data-state={note.state}
                style={{ borderStyle: suggested ? 'dashed' : 'solid' }}
              >
                {note.startMs != null ? (
                  <button type="button" className="inbox-ann-tm clickable" onClick={() => onSeek(start)}>
                    {timeText}
                  </button>
                ) : (
                  <span className="inbox-ann-tm">{timeText}</span>
                )}
                <span className="inbox-tech-chip">
                  {domLabel && <span className="inbox-tech-dom">{domLabel}</span>}
                  {label}
                </span>
                {note.note && label !== note.note && (
                  <span className="inbox-ann-note">{note.note}</span>
                )}
                <div className="inbox-ann-actions">
                  {suggested ? (
                    <>
                      <span className="inbox-ai-label">{t.aiSuggestion}</span>
                      <Button size="sm" disabled={disabled || isEditing} onClick={() => onConfirm(note)}>
                        <Check />{t.confirm}
                      </Button>
                      <Button size="icon" variant="ghost" className="inbox-ann-icon" disabled={disabled || isEditing}
                        aria-label={t.reject} title={t.reject} onClick={() => onReject(note)}>
                        <X />
                      </Button>
                    </>
                  ) : (
                    <span className="inbox-status-dot">{t.confirmed}</span>
                  )}
                  <Button size="icon" variant="ghost" className="inbox-ann-icon" disabled={disabled}
                    aria-pressed={isEditing} aria-label={t.edit} title={t.edit}
                    onClick={() => startEdit(isEditing ? undefined : note)}>
                    <Pencil />
                  </Button>
                  <Button size="icon" variant="ghost" className="inbox-ann-icon" disabled={disabled}
                    aria-label={t.remove} title={t.remove}
                    onClick={() => void handleDelete(note)}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>

        {(composerOpen || editing) && (
          <form className="inbox-ann-form" key={formKey} onSubmit={e => void submit(e)}>
            <fieldset disabled={disabled}>
              <TechniquePicker
                name="technique"
                techniques={techniques}
                domains={domains}
                value={selectedTechId}
                disabled={disabled}
                ariaLabel={t.technique}
                onChange={setSelectedTechId}
                onPropose={q => setProposeQuery(q)}
              />
              <Select value={scope} aria-label={t.notes} disabled={disabled}
                onChange={e => { setScope(e.target.value as AnnotationScopeType); setInvalid(false) }}>
                <option value="WHOLE">{t.whole}</option>
                <option value="TIME_RANGE">{t.range}</option>
                <option value="REGION">{t.region}</option>
              </Select>
              {timed && <>
                <label>
                  {t.start}
                  <input className="input" required type="number" min={0} max={asset.durationMs ?? undefined}
                    defaultValue={editing?.startMs ?? draftRange?.startMs ?? 0} name="start" />
                </label>
                <label>
                  {t.end}
                  <input className="input" required type="number" min={1} max={asset.durationMs ?? undefined}
                    defaultValue={editing?.endMs ?? draftRange?.endMs ?? (asset.durationMs || 1000)} name="end" />
                </label>
                {!!cuts.length && (
                  <label className="inbox-check">
                    <input type="checkbox" checked={snapping} onChange={e => setSnapping(e.target.checked)} />
                    {t.cuts} ±{thresholdMs} ms
                  </label>
                )}
              </>}
              {scope === 'REGION' && ([
                ['x', t.left, 0], ['y', t.top, 0], ['width', t.width, 50], ['height', t.height, 50],
              ] as const).map(([key, fieldLabel, initial]) => (
                <label key={key}>
                  {fieldLabel} %
                  <input className="input" type="number" min={initial ? 1 : 0} max={100}
                    name={key} required step="any"
                    defaultValue={editing?.region ? editing.region[key] * 100 : initial} />
                </label>
              ))}
              <input className="input" name="note" defaultValue={editing?.note ?? ''} placeholder={t.note}
                aria-label={t.note} />
              <div className="inbox-ann-form-btns">
                <Button type="submit" size="sm" variant="primary" disabled={!editing && !techniques.length}>
                  {editing ? t.apply : <><Plus />{timed ? t.segment : t.add}</>}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => { startEdit(); setComposerOpen(false) }}>
                  {t.cancel}
                </Button>
              </div>
            </fieldset>
            {invalid && <p className="error" role="alert">{t.invalid}</p>}
          </form>
        )}
      </section>

      {proposeQuery !== null && (
        <ProposeTechniqueDialog
          open
          domains={domains}
          techniques={techniques}
          role={shell?.user.role ?? 'MEMBER'}
          context={{
            initialQuery: proposeQuery,
            sourceAsset: asset,
            whySaved: asset.whySaved,
            segmentRange: draftRange ?? (editing?.startMs != null && editing.endMs != null ? { startMs: editing.startMs, endMs: editing.endMs } : undefined),
          }}
          layer="elevated"
          onClose={() => setProposeQuery(null)}
          onUseExisting={tech => {
            setSelectedTechId(tech.id)
            setProposeQuery(null)
          }}
        />
      )}
    </div>
  )
}
