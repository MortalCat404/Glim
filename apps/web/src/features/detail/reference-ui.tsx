import { Dialog } from '@base-ui/react/dialog'
import {
  DomainSlugSchema, PromptTargetSchema, type DomainSlug, type Locale, type PromptConflictWarning,
  type PromptReferenceItemInput, type PromptTarget,
} from '@glim/contracts'
import { AlertTriangle, ShieldAlert, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChoiceChip } from '../../components/ui/Badge.js'
import { Select } from '../../components/ui/Select.js'
import { dismissToast, pushToast, type ToastAction } from '../../components/ui/Toast.js'
import { Button } from '../../components/ui/Button.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { copy, useCopy } from './copy.js'
import './reference.css'

export const AVOID_KEYS = ['branding', 'subject', 'palette', 'composition', 'text'] as const
export type AvoidKey = (typeof AVOID_KEYS)[number]

const legacyAvoidMap = new Map<string, AvoidKey>([
  ['品牌标识', 'branding'], ['品牌元素', 'branding'], ['Branding', 'branding'],
  ['主体形象', 'subject'], ['原主体', 'subject'], ['Subject', 'subject'],
  ['配色', 'palette'], ['Color palette', 'palette'],
  ['构图', 'composition'], ['Composition', 'composition'],
  ['原文案', 'text'], ['文案字体', 'text'], ['Original copy', 'text'], ['Copy & type', 'text'],
])

export function normalizeAvoidKey(value: string): string {
  return legacyAvoidMap.get(value) ?? value
}

export function resolveDoNotBorrow(values: string[] | undefined, locale: Locale): string[] | undefined {
  if (!values?.length) return undefined
  return [...new Set(values.map(raw => {
    const key = normalizeAvoidKey(raw)
    return (AVOID_KEYS as readonly string[]).includes(key) ? copy(locale, key as AvoidKey) : raw
  }))]
}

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

export function ReferencePanel({
  title, subtitle, headerExtra, footer, onClose, children, compact = false, variant, initialFocus, assetId,
}: {
  title: string
  subtitle?: string
  headerExtra?: ReactNode
  footer?: ReactNode
  onClose: () => void
  children: ReactNode
  compact?: boolean
  variant?: 'drawer' | 'sheet' | 'compact' | 'wide'
  initialFocus?: Dialog.Popup.Props['initialFocus']
  assetId?: string | undefined
}) {
  const { t } = useCopy()
  const panelId = useId()
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (assetId) return
    playbackCoordinator.enterDetailMutex(panelId)
    return () => playbackCoordinator.exitDetailMutex(panelId)
  }, [assetId, panelId])
  const mode = variant ?? (compact ? 'compact' : 'drawer')
  const panelClass = mode === 'sheet' ? 'ref-panel ref-sheet'
    : mode === 'wide' ? 'ref-panel ref-compact ref-wide'
    : mode === 'compact' ? 'ref-panel ref-compact'
    : 'ref-panel ref-drawer'
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Portal>
        <Dialog.Backdrop className="ref-scrim" />
        <Dialog.Popup className={panelClass} ref={panel} tabIndex={-1} initialFocus={initialFocus ?? panel} data-glim-reference={assetId}>
          <header className="ref-heading">
            <div className="ref-heading-main">
              <Dialog.Title>{title}</Dialog.Title>
              {subtitle && <span className="ref-heading-sub">{subtitle}</span>}
            </div>
            {headerExtra && <div className="ref-heading-extra">{headerExtra}</div>}
            <Dialog.Close render={<Button variant="ghost" size="icon" aria-label={t('close')} />}><X /></Dialog.Close>
          </header>
          <div className={mode === 'sheet' ? 'ref-sheet-body' : 'ref-stack ref-content'}>{children}</div>
          {footer && <footer className="ref-foot">{footer}</footer>}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function toggle<T>(items: T[], item: T) {
  return items.includes(item) ? items.filter(x => x !== item) : [...items, item]
}

export function DimensionFields({ item, onChange, auto = false, scopedDomains }: {
  item: PromptReferenceItemInput
  onChange: (item: PromptReferenceItemInput) => void
  auto?: boolean
  scopedDomains?: readonly DomainSlug[]
}) {
  const { t } = useCopy()
  const [showAll, setShowAll] = useState(false)
  const borrow = item.borrow ?? []
  const avoid = (item.doNotBorrow ?? []).map(normalizeAvoidKey)
  const domainList = scopedDomains?.length && !showAll
    ? [...new Set([...scopedDomains, ...borrow])]
    : DomainSlugSchema.options
  const hasMoreDomains = !!scopedDomains?.length && domainList.length < DomainSlugSchema.options.length
  function select(slug: DomainSlug) { onChange({ ...item, borrow: toggle(borrow, slug) }) }
  return (
    <div className="ref-stack ref-fields">
      <fieldset>
        <legend>{t('borrow')}</legend>
        <div className="ref-row">
          {auto && (
            <label>
              <input type="checkbox" checked={item.borrow === undefined} onChange={() =>
                onChange({ ...item, borrow: item.borrow ? undefined : [] })} />{t('automatic')}
            </label>
          )}
          {domainList.map(slug => (
            <label key={slug}>
              <input type="checkbox" checked={borrow.includes(slug)} onChange={() => select(slug)} />{t(slug)}
            </label>
          ))}
          {hasMoreDomains && (
            <button type="button" className="ref-more-dims" onClick={() => setShowAll(true)}>
              + {t('allDomains')}
            </button>
          )}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t('avoid')}</legend>
        <div className="ref-choices">
          {AVOID_KEYS.map(key => (
            <ChoiceChip key={key} selected={avoid.includes(key)}
              onClick={() => onChange({ ...item, doNotBorrow: toggle(avoid, key) })}>{t(key)}</ChoiceChip>
          ))}
        </div>
      </fieldset>
    </div>
  )
}

export function TargetField({ value, onChange }: { value: PromptTarget; onChange: (value: PromptTarget) => void }) {
  const { t } = useCopy()
  return (
    <label className="field">{t('target')}
      <Select value={value} onChange={e => onChange(PromptTargetSchema.parse(e.target.value))}>
        {PromptTargetSchema.options.map(target => <option key={target} value={target}>{t(target)}</option>)}
      </Select>
    </label>
  )
}

export function ConflictWarnings({ warnings, inspiration = false, items = [] }: {
  warnings: PromptConflictWarning[]; inspiration?: boolean; items?: readonly PromptReferenceItemInput[]
}) {
  const { t, locale } = useCopy()
  function affected(warning: PromptConflictWarning) {
    const numbers = items.flatMap(({ assetId }, index) => warning.assetIds.includes(assetId) ? [index + 1] : [])
    if (!numbers.length) return null
    // The basket holds at most 20 items, matching the Unicode circled digits ①–⑳.
    const list = locale === 'en' ? numbers.map(n => '#' + n).join(', ')
      : numbers.map(n => String.fromCodePoint(0x2460 + n - 1)).join('、')
    return <strong className="ref-affected">{t('affects')} {list}</strong>
  }
  const showInspo = inspiration || warnings.some(w => w.code === 'INSPIRATION_GUARDRAIL')
  const others = warnings.filter(w => w.code !== 'INSPIRATION_GUARDRAIL')
  if (!showInspo && !others.length) return <div className="ref-notices" aria-live="polite" />
  return (
    <div className="ref-notices" aria-live="polite">
      {showInspo && (
        <p data-warning="INSPIRATION_GUARDRAIL">
          <ShieldAlert /><span>{t('inspiration')}</span>
        </p>
      )}
      {others.map(w => (
        <p key={w.code} data-warning={w.code}>
          <AlertTriangle /><span>{w.message}{affected(w)}</span>
        </p>
      ))}
    </div>
  )
}

export type FeedbackAction = ToastAction

export function showReferenceToast(title: string, action?: ToastAction, id?: string) {
  pushToast({ title, action }, id)
}

export function useFeedback() {
  // Undo and picker actions are tied to the invoking workspace.
  const actionId = useId()
  useEffect(() => () => dismissToast(actionId), [actionId])
  function notify(text: string, action?: ToastAction) {
    showReferenceToast(text, action, action ? actionId : undefined)
  }
  return { notify }
}
