import { Dialog } from '@base-ui/react/dialog'
import {
  DomainSlugSchema, PromptTargetSchema, type DomainSlug, type PromptConflictWarning,
  type PromptReferenceItemInput, type PromptTarget,
} from '@glim/contracts'
import { X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '../../components/ui/Button.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { useCopy } from './copy.js'
import './reference.css'

export function useShortcut(key: string, action: () => void, enabled = true, assetId?: string) {
  const handler = useRef(action)
  useLayoutEffect(() => { handler.current = action })
  useEffect(() => {
    if (!enabled) return
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey
        || event.altKey || event.shiftKey || event.key.toLowerCase() !== key) return
      const focus = document.activeElement
      if (focus instanceof HTMLElement && (focus.matches('input,textarea,select,[role=textbox]') || focus.isContentEditable)) return
      const owner = playbackCoordinator.getSnapshot().detailOwnerId
      if (owner && owner !== assetId && key !== 'b') return
      if (assetId && !owner) {
        const active = focus?.closest('[data-glim-reference]') ?? document.querySelector('[data-glim-reference]:hover')
        if (active ? active.getAttribute('data-glim-reference') !== assetId
          : document.querySelectorAll(`[data-glim-key="${key}"]`).length !== 1) return
      }
      event.preventDefault()
      handler.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, key, assetId])
}

export function ReferencePanel({ title, onClose, children, compact = false, initialFocus, assetId }: {
  title: string; onClose: () => void; children: ReactNode; compact?: boolean
  initialFocus?: Dialog.Popup.Props['initialFocus']; assetId?: string | undefined
}) {
  const { t } = useCopy()
  const panelId = useId()
  useLayoutEffect(() => {
    if (assetId) return
    playbackCoordinator.enterDetailMutex(panelId)
    return () => playbackCoordinator.exitDetailMutex(panelId)
  }, [assetId, panelId])
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
    <Dialog.Portal>
      <Dialog.Backdrop className="ref-scrim" />
      <Dialog.Popup className={compact ? 'ref-panel ref-compact' : 'ref-panel'} initialFocus={initialFocus}
        data-glim-reference={assetId}>
        <header className="ref-heading">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close render={<Button variant="ghost" size="icon" aria-label={t('close')} />}><X /></Dialog.Close>
        </header>
        <div className="ref-stack ref-content">{children}</div>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>
}

function toggle<T>(items: T[], item: T) {
  return items.includes(item) ? items.filter(x => x !== item) : [...items, item]
}

export function DimensionFields({ item, onChange, auto = false }: {
  item: PromptReferenceItemInput; onChange: (item: PromptReferenceItemInput) => void; auto?: boolean
}) {
  const { t } = useCopy()
  const borrow = item.borrow ?? []
  const avoid = item.doNotBorrow ?? []
  function select(slug: DomainSlug) { onChange({ ...item, borrow: toggle(borrow, slug) }) }
  return <div className="ref-stack ref-fields">
    <fieldset><legend>{t('borrow')}</legend><div className="ref-row">
      {auto && <label><input type="checkbox" checked={item.borrow === undefined} onChange={() =>
        onChange({ ...item, borrow: item.borrow ? undefined : [] })} />{t('automatic')}</label>}
      {DomainSlugSchema.options.map(slug => <label key={slug}>
        <input type="checkbox" checked={borrow.includes(slug)} onChange={() => select(slug)} />{t(slug)}
      </label>)}
    </div></fieldset>
    <fieldset><legend>{t('avoid')}</legend><div className="ref-row">
      {(['subject', 'branding', 'text'] as const).map(key => <label key={key}>
        <input type="checkbox" checked={avoid.includes(t(key))}
          onChange={() => onChange({ ...item, doNotBorrow: toggle(avoid, t(key)) })} />{t(key)}
      </label>)}
    </div></fieldset>
  </div>
}

export function TargetField({ value, onChange }: { value: PromptTarget; onChange: (value: PromptTarget) => void }) {
  const { t } = useCopy()
  return <label className="field">{t('target')}
    <select className="input" value={value} onChange={e => onChange(PromptTargetSchema.parse(e.target.value))}>
      {PromptTargetSchema.options.map(target => <option key={target} value={target}>{t(target)}</option>)}
    </select>
  </label>
}

export function ConflictWarnings({ warnings, inspiration = false }: {
  warnings: PromptConflictWarning[]; inspiration?: boolean
}) {
  const { t } = useCopy()
  return <div className="ref-notices" aria-live="polite">
    {(inspiration || warnings.some(w => w.code === 'INSPIRATION_GUARDRAIL')) &&
      <p data-warning="INSPIRATION_GUARDRAIL">{t('inspiration')}</p>}
    {warnings.filter(w => w.code !== 'INSPIRATION_GUARDRAIL').map(w =>
      <p key={w.code} data-warning={w.code}>{w.message}</p>)}
  </div>
}

export function useFeedback() {
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 3500)
    return () => clearTimeout(timer)
  }, [message])
  return { notify: setMessage, feedback: message ? <span className="ref-toast" role="status">{message}</span> : null }
}
