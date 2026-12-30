import { Dialog } from '@base-ui/react/dialog'
import {
  PromptTargetSchema, type DomainSlug, type Locale, type PromptConflictWarning,
  type PromptReferenceItemInput, type PromptTarget,
} from '@glim/contracts'
import { AlertTriangle, ChevronLeft, ChevronRight, ShieldAlert, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChoiceChip } from '../../components/ui/Badge.js'
import { Button } from '../../components/ui/Button.js'
import { stepSpring1 } from '../../components/ui/GlimBookmarkButton.js'
import { Select } from '../../components/ui/Select.js'
import { dismissToast, pushToast, type ToastAction } from '../../components/ui/Toast.js'
import { PRIMARY_DOMAIN_SLUGS } from '../../layouts/navigation.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { copy, useCopy } from './copy.js'
import './reference.css'

export function appleRubberband(over: number, dim: number, c = 0.55) {
  return (over * dim * c) / (dim + c * Math.abs(over))
}

export function appleProject(v: number, d = 0.996) {
  return ((v / 1000) * d) / (1 - d)
}

function isReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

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

export interface SheetNavControls {
  hasPrev: boolean
  hasNext: boolean
  prevTitle: string
  nextTitle: string
  onPrev: () => void
  onNext: () => void
}

export function ReferencePanel({
  title, subtitle, headerLeft, headerExtra, footer, onClose, children, compact = false, variant, initialFocus, assetId, scrolled = false, sheetNav,
}: {
  title: string
  subtitle?: string
  headerLeft?: ReactNode
  headerExtra?: ReactNode
  footer?: ReactNode
  onClose: () => void
  children: ReactNode
  compact?: boolean
  variant?: 'drawer' | 'sheet' | 'compact' | 'wide'
  initialFocus?: Dialog.Popup.Props['initialFocus']
  assetId?: string | undefined
  scrolled?: boolean
  sheetNav?: SheetNavControls | undefined
}) {
  const { t } = useCopy()
  const panelId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [panelEl, setPanelEl] = useState<HTMLDivElement | null>(null)
  const [scrimEl, setScrimEl] = useState<HTMLDivElement | null>(null)
  const [headerEl, setHeaderEl] = useState<HTMLElement | null>(null)
  const navPrevRef = useRef<HTMLButtonElement | null>(null)
  const navNextRef = useRef<HTMLButtonElement | null>(null)
  const enteredRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const dismissRef = useRef<(initV?: number) => void>(() => onCloseRef.current())

  useLayoutEffect(() => {
    if (assetId) return
    playbackCoordinator.enterDetailMutex(panelId)
    return () => playbackCoordinator.exitDetailMutex(panelId)
  }, [assetId, panelId])

  const mode = variant ?? (compact ? 'compact' : 'drawer')

  useEffect(() => {
    if (mode !== 'sheet') {
      dismissRef.current = () => onCloseRef.current()
      return
    }
    const el = panelEl
    const hd = headerEl
    const scrim = scrimEl
    if (!el || !hd) return

    const workspace = document.querySelector<HTMLElement>('.workspace')
    const originY = Math.round(window.scrollY + window.innerHeight * 0.5)
    let y = 0
    let vy = 0
    let raf = 0
    let closing = false

    function stop() {
      if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    }

    function apply() {
      if (!el) return
      const dist = Math.max(420, window.innerHeight * 0.72)
      const p = Math.min(1, Math.max(0, 1 - Math.max(0, y) / dist))
      el.style.transform = Math.abs(y) < 0.05 ? '' : `translate3d(0, ${y.toFixed(2)}px, 0)`
      if (scrim) scrim.style.opacity = p.toFixed(3)
      if (navPrevRef.current) navPrevRef.current.style.opacity = p.toFixed(3)
      if (navNextRef.current) navNextRef.current.style.opacity = p.toFixed(3)
      if (workspace && !isReducedMotion()) {
        if (p > 0.002) {
          const sc = 1 - 0.014 * p
          workspace.style.transformOrigin = `50% ${originY}px`
          workspace.style.transform = `scale(${sc.toFixed(4)})`
        } else {
          workspace.style.transform = ''
          workspace.style.transformOrigin = ''
        }
      }
    }

    function springTo(
      target: number,
      opt: { initV?: number; response?: number; damping?: number; exitAt?: number; onDone?: () => void } = {},
    ) {
      stop()
      if (opt.initV !== undefined) vy = opt.initV
      const response = opt.response ?? 0.34
      const damping = opt.damping ?? 1.0
      if (isReducedMotion()) {
        y = target
        vy = 0
        apply()
        opt.onDone?.()
        return
      }
      let lastT = performance.now()
      const tick = (now: number) => {
        const dt = Math.min(0.032, (now - lastT) / 1000 || 0.016)
        lastT = now
        ;[y, vy] = stepSpring1(y, vy, target, damping, response, dt)
        apply()
        if (
          (opt.exitAt !== undefined && y >= opt.exitAt) ||
          (Math.abs(y - target) < 0.45 && Math.abs(vy) < 2)
        ) {
          y = target
          vy = 0
          apply()
          raf = 0
          opt.onDone?.()
          return
        }
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }

    function dismiss(initV = 0) {
      if (closing) return
      closing = true
      if (isReducedMotion()) {
        el!.style.transition = 'opacity 150ms ease'
        el!.style.opacity = '0'
        if (scrim) {
          scrim.style.transition = 'opacity 150ms ease'
          scrim.style.opacity = '0'
        }
        if (navPrevRef.current) navPrevRef.current.style.opacity = '0'
        if (navNextRef.current) navNextRef.current.style.opacity = '0'
        setTimeout(() => onCloseRef.current(), 155)
        return
      }
      const target = Math.max(480, window.innerHeight * 0.78)
      const v = Math.min(2200, Math.max(420, initV || 0))
      springTo(target, {
        initV: v,
        response: 0.28,
        damping: 1.0,
        exitAt: target - 16,
        onDone: () => onCloseRef.current(),
      })
    }
    dismissRef.current = dismiss

    // Prototype Apple Fluid Sheet entrance: rise from bottom (240px -> 0) coupled to scrim + background scale
    if (!enteredRef.current) {
      enteredRef.current = true
      if (isReducedMotion()) {
        y = 0
        el.style.transform = ''
        el.style.transition = 'opacity 180ms ease'
        el.style.opacity = '0'
        if (scrim) {
          scrim.style.transition = 'opacity 180ms ease'
          scrim.style.opacity = '0'
        }
        raf = requestAnimationFrame(() => {
          raf = 0
          el.style.opacity = '1'
          if (scrim) scrim.style.opacity = '1'
          if (navPrevRef.current) navPrevRef.current.style.opacity = '1'
          if (navNextRef.current) navNextRef.current.style.opacity = '1'
        })
      } else {
        y = Math.min(window.innerHeight * 0.30, 240)
        vy = 0
        apply()
        raf = requestAnimationFrame(() => springTo(0, { response: 0.34, damping: 1.0 }))
      }
    } else {
      y = 0
      apply()
    }

    let down = false
    let dragging = false
    let pid: number | null = null
    let startY = 0
    let baseY = 0
    let hist: Array<{ y: number; t: number }> = []

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !(e.target instanceof Element)) return
      if (e.target.closest('button, a, input, select, .spring-seg, [role="menuitem"]')) return
      stop()
      closing = false
      down = true
      dragging = false
      pid = e.pointerId
      startY = e.clientY
      baseY = y
      hist = [{ y: e.clientY, t: performance.now() }]
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!down || e.pointerId !== pid) return
      const dy = e.clientY - startY
      if (!dragging && Math.abs(dy) > 6) {
        dragging = true
        hd.classList.add('grabbing')
        try { hd.setPointerCapture(pid) } catch { /* ignore */ }
      }
      if (!dragging) return
      const now = performance.now()
      hist.push({ y: e.clientY, t: now })
      while (hist.length > 2 && now - hist[0]!.t > 90) hist.shift()
      const raw = baseY + dy
      y = raw < 0 ? (isReducedMotion() ? 0 : appleRubberband(raw, 220, 0.42)) : raw
      apply()
    }

    const onPointerEnd = (e: PointerEvent) => {
      if (!down || e.pointerId !== pid) return
      down = false
      hd.classList.remove('grabbing')
      try { hd.releasePointerCapture(pid) } catch { /* ignore */ }
      if (!dragging) return
      dragging = false
      const first = hist[0]
      const last = hist[hist.length - 1]
      const dt = last && first ? Math.max(8, last.t - first.t) : 16
      const velocity = last && first ? ((last.y - first.y) / dt) * 1000 : 0
      const projected = y + appleProject(velocity, 0.996)
      const thresh = Math.min(window.innerHeight * 0.28, 220)
      if (y > 0 && (projected > thresh || velocity > 720)) {
        dismiss(velocity)
      } else {
        const wasRubber = y < 0
        springTo(0, { initV: velocity * 0.65, response: 0.32, damping: wasRubber ? 0.86 : 1.0 })
      }
    }

    hd.addEventListener('pointerdown', onPointerDown)
    hd.addEventListener('pointermove', onPointerMove)
    hd.addEventListener('pointerup', onPointerEnd)
    hd.addEventListener('pointercancel', onPointerEnd)

    return () => {
      stop()
      hd.classList.remove('grabbing')
      hd.removeEventListener('pointerdown', onPointerDown)
      hd.removeEventListener('pointermove', onPointerMove)
      hd.removeEventListener('pointerup', onPointerEnd)
      hd.removeEventListener('pointercancel', onPointerEnd)
      if (workspace) {
        workspace.style.transform = ''
        workspace.style.transformOrigin = ''
      }
    }
  }, [mode, panelEl, headerEl, scrimEl])

  const panelClass = mode === 'sheet' ? 'ref-panel ref-sheet'
    : mode === 'wide' ? 'ref-panel ref-compact ref-wide'
    : mode === 'compact' ? 'ref-panel ref-compact'
    : 'ref-panel ref-drawer'
  const isSheet = mode === 'sheet'

  function attachScrim(node: HTMLDivElement | null) {
    if (node && isSheet && !enteredRef.current && !isReducedMotion()) {
      node.style.opacity = '0'
    }
    setScrimEl(node)
  }

  function attachPanel(node: HTMLDivElement | null) {
    panel.current = node
    if (node && isSheet && !enteredRef.current && !isReducedMotion()) {
      node.style.transform = `translate3d(0, ${Math.min(window.innerHeight * 0.30, 240)}px, 0)`
    }
    setPanelEl(node)
  }

  function attachNavArrow(ref: { current: HTMLButtonElement | null }) {
    return (node: HTMLButtonElement | null) => {
      ref.current = node
      if (node && isSheet && !enteredRef.current && !isReducedMotion()) {
        node.style.opacity = '0'
      }
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open, details) => {
        if (open) return
        if (
          details?.reason === 'outside-press' &&
          details.event?.target instanceof Element &&
          details.event.target.closest('.dnav-arrow')
        ) {
          details.cancel()
          return
        }
        dismissRef.current(0)
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop
          ref={attachScrim}
          className={isSheet ? 'ref-scrim ref-scrim-sheet' : 'ref-scrim'}
        />
        <Dialog.Popup
          className={panelClass}
          ref={attachPanel}
          tabIndex={-1}
          initialFocus={initialFocus ?? panel}
          data-glim-reference={assetId}
        >
          {mode === 'sheet' ? (
            <header ref={setHeaderEl} className={scrolled ? 'ref-heading sheet-head scrolled' : 'ref-heading sheet-head'}>
              <span className="sheet-grab" aria-hidden="true" />
              <div className="dhead-id">
                <Dialog.Title className="dhead-title">{title}</Dialog.Title>
                {headerLeft}
                {!headerLeft && subtitle && <span className="dhead-meta"><span className="mono">{subtitle}</span></span>}
              </div>
              <div className="dhead-acts">
                {headerExtra}
                <Dialog.Close render={
                  <button type="button" className="dhead-close" aria-label={t('close')} title={`${t('close')} · Esc`} />
                }><X /></Dialog.Close>
              </div>
            </header>
          ) : (
            <header className="ref-heading">
              <div className="ref-heading-main">
                <Dialog.Title>{title}</Dialog.Title>
                {subtitle && <span className="ref-heading-sub">{subtitle}</span>}
              </div>
              {headerExtra && <div className="ref-heading-extra">{headerExtra}</div>}
              <Dialog.Close render={<Button variant="ghost" size="icon" aria-label={t('close')} />}><X /></Dialog.Close>
            </header>
          )}
          <div className={mode === 'sheet' ? 'ref-sheet-body' : 'ref-stack ref-content'}>{children}</div>
          {footer && <footer className="ref-foot">{footer}</footer>}
        </Dialog.Popup>
        {isSheet && sheetNav && (
          <>
            <button
              ref={attachNavArrow(navPrevRef)}
              type="button"
              className="dnav-arrow prev"
              disabled={!sheetNav.hasPrev}
              title={sheetNav.prevTitle}
              aria-label={sheetNav.prevTitle}
              onPointerDown={e => e.stopPropagation()}
              onClick={sheetNav.onPrev}
            >
              <ChevronLeft />
            </button>
            <button
              ref={attachNavArrow(navNextRef)}
              type="button"
              className="dnav-arrow next"
              disabled={!sheetNav.hasNext}
              title={sheetNav.nextTitle}
              aria-label={sheetNav.nextTitle}
              onPointerDown={e => e.stopPropagation()}
              onClick={sheetNav.onNext}
            >
              <ChevronRight />
            </button>
          </>
        )}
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
  const allDomains: readonly DomainSlug[] = [...new Set([...PRIMARY_DOMAIN_SLUGS, ...(scopedDomains ?? []), ...borrow])]
  const domainList = scopedDomains?.length && !showAll
    ? [...new Set([...scopedDomains, ...borrow])]
    : allDomains
  const hasMoreDomains = !!scopedDomains?.length && domainList.length < allDomains.length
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
