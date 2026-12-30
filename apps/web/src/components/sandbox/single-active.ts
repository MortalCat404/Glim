import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'

type ActivationOptions = { delayMs?: number }
type HoverTarget = { id?: string; onSettled: () => void }
const SCROLL_SETTLE_MS = 120

/** One pending hover and one mounted owner across gallery and detail previews. */
export class SingleActiveSandboxController {
  private current: string | null = null
  private pending: { id: string; timer: ReturnType<typeof setTimeout> } | undefined
  private readonly listeners = new Set<() => void>()
  private hoverWatchers = 0
  private hoverBlockedUntil = 0
  private settleTimer: ReturnType<typeof setTimeout> | undefined
  private readonly hoverTargets = new Map<Element, HoverTarget>()
  private lastPointer: { x: number; y: number } | null = null

  get activeId() { return this.current }

  isActive(id: string) { return this.current === id }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** All mounted hover cards share one listener. Scrolling never starts a timer without registered targets. */
  watchHoverScroll() {
    if (++this.hoverWatchers === 1) {
      window.addEventListener('scroll', this.onScroll, { passive: true })
    }
    return () => {
      if (--this.hoverWatchers === 0) {
        window.removeEventListener('scroll', this.onScroll)
        this.cancelSettle()
      }
    }
  }

  /** Track a mounted hover stage so scrolling that settles under a stationary pointer auto-activates it. */
  watchHoverTarget(element: Element, onSettled: () => void, ownerId?: string) {
    const first = this.hoverTargets.size === 0
    this.hoverTargets.set(element, ownerId !== undefined ? { id: ownerId, onSettled } : { onSettled })
    const stopScroll = this.watchHoverScroll()
    if (first && typeof document !== 'undefined') {
      document.addEventListener('pointermove', this.onPointerTrack, { passive: true })
      document.addEventListener('pointerover', this.onPointerTrack, { passive: true })
      document.addEventListener('pointerdown', this.onPointerTrack, { passive: true })
      document.documentElement?.addEventListener('pointerleave', this.clearPointer, { passive: true })
      window.addEventListener('blur', this.clearPointer)
    }
    return () => {
      this.hoverTargets.delete(element)
      stopScroll()
      if (this.hoverTargets.size === 0) {
        this.cancelSettle()
        this.lastPointer = null
        if (typeof document !== 'undefined') {
          document.removeEventListener('pointermove', this.onPointerTrack)
          document.removeEventListener('pointerover', this.onPointerTrack)
          document.removeEventListener('pointerdown', this.onPointerTrack)
          document.documentElement?.removeEventListener('pointerleave', this.clearPointer)
          window.removeEventListener('blur', this.clearPointer)
        }
      }
    }
  }

  private readonly onPointerTrack = (event: PointerEvent) => {
    if (event.pointerType === 'touch') {
      this.lastPointer = null
      return
    }
    this.lastPointer = { x: event.clientX, y: event.clientY }
  }

  private readonly clearPointer = () => {
    this.lastPointer = null
  }

  private readonly onScroll = () => {
    this.hoverBlockedUntil = performance.now() + SCROLL_SETTLE_MS
    this.cancelPending()
    if (this.hoverTargets.size > 0) {
      this.cancelSettle()
      this.settleTimer = setTimeout(this.onScrollSettled, SCROLL_SETTLE_MS)
    }
  }

  private readonly onScrollSettled = () => {
    this.settleTimer = undefined
    this.hoverBlockedUntil = 0
    const match = this.findHoveredTarget()
    if (this.current && this.isRegisteredHoverOwner(this.current) && match?.[1].id !== this.current) {
      this.setActive(null)
    }
    match?.[1].onSettled()
  }

  private isRegisteredHoverOwner(id: string) {
    for (const target of this.hoverTargets.values()) {
      if (target.id === id) return true
    }
    return false
  }

  private findHoveredTarget(): [Element, HoverTarget] | undefined {
    if (this.lastPointer && typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
      let node: Element | null = document.elementFromPoint(this.lastPointer.x, this.lastPointer.y)
      while (node) {
        const target = this.hoverTargets.get(node)
        if (target) return [node, target]
        node = node.parentElement
      }
      return undefined
    }
    for (const [element, target] of this.hoverTargets) {
      if (element.isConnected && element.matches?.(':hover')) return [element, target]
    }
    return undefined
  }

  requestActivate(id: string, { delayMs = 150 }: ActivationOptions = {}) {
    if (delayMs > 0 && this.pending?.id === id) return
    this.cancelPending()
    if (this.isActive(id)) return
    if (delayMs <= 0) return this.activateImmediate(id)
    if (performance.now() < this.hoverBlockedUntil) return
    this.pending = { id, timer: setTimeout(() => this.activateImmediate(id), delayMs) }
  }

  activateImmediate(id: string) {
    this.cancelPending()
    this.setActive(id)
  }

  deactivate(id: string) {
    if (this.pending?.id === id) this.cancelPending()
    if (this.isActive(id)) this.setActive(null)
  }

  pauseAll() {
    this.cancelSettle()
    this.cancelPending()
    this.setActive(null)
  }

  private cancelPending() {
    if (this.pending) clearTimeout(this.pending.timer)
    this.pending = undefined
  }

  private cancelSettle() {
    if (this.settleTimer) clearTimeout(this.settleTimer)
    this.settleTimer = undefined
  }

  private setActive(id: string | null) {
    if (this.current === id) return
    this.current = id
    for (const listener of this.listeners) listener()
  }
}

export const singleActiveSandbox = new SingleActiveSandboxController()

export function useSingleActiveSandbox(id: string) {
  const active = useSyncExternalStore(
    singleActiveSandbox.subscribe, () => singleActiveSandbox.isActive(id), () => false,
  )
  const actions = useMemo(() => ({
    requestActivate: (options?: ActivationOptions) => singleActiveSandbox.requestActivate(id, options),
    activateImmediate: () => singleActiveSandbox.activateImmediate(id),
    deactivate: () => singleActiveSandbox.deactivate(id),
    pauseAll: () => singleActiveSandbox.pauseAll(),
  }), [id])
  useLayoutEffect(() => actions.deactivate, [actions])
  return { active, ...actions }
}
