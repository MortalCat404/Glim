import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'

interface Entry {
  ratio: number
  hovered: boolean
  order: number
}

/** Bounded live sandbox pool for visible gallery motion cards (prioritizes on-screen & hovered cards). */
export class ViewportSandboxPool {
  private readonly visible = new Map<string, Entry>()
  private readonly active = new Set<string>()
  private readonly listeners = new Set<() => void>()
  private suspended = false
  private wired = false
  private seq = 0

  constructor(private readonly maxConcurrent = 24) {}

  private ensureWired() {
    if (this.wired || typeof document === 'undefined') return
    this.wired = true
    const syncSuspension = () => {
      const next = document.hidden || playbackCoordinator.getSnapshot().detailOwnerId !== null
      if (next === this.suspended) return
      this.suspended = next
      this.rebalance()
    }
    playbackCoordinator.subscribe(syncSuspension)
    document.addEventListener('visibilitychange', syncSuspension)
    syncSuspension()
  }

  isActive(id: string) {
    return this.active.has(id)
  }

  get activeCount() {
    return this.active.size
  }

  readonly subscribe = (listener: () => void) => {
    this.ensureWired()
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  join(id: string, ratio = 1) {
    this.ensureWired()
    const existing = this.visible.get(id)
    if (existing) {
      if (Math.abs(existing.ratio - ratio) < 0.05) return
      existing.ratio = ratio
    } else {
      this.visible.set(id, { ratio, hovered: false, order: ++this.seq })
    }
    this.rebalance()
  }

  setHovered(id: string, hovered: boolean) {
    const existing = this.visible.get(id)
    if (!existing || existing.hovered === hovered) return
    existing.hovered = hovered
    this.rebalance()
  }

  leave(id: string) {
    if (!this.visible.delete(id) && !this.active.has(id)) return
    this.rebalance()
  }

  private rebalance() {
    const next = new Set<string>()
    if (!this.suspended) {
      if (this.visible.size <= this.maxConcurrent) {
        for (const id of this.visible.keys()) next.add(id)
      } else {
        const ranked = [...this.visible.entries()].sort(([, a], [, b]) =>
          Number(b.hovered) - Number(a.hovered) || b.ratio - a.ratio || a.order - b.order,
        )
        for (let i = 0; i < this.maxConcurrent && i < ranked.length; i++) {
          next.add(ranked[i]![0])
        }
      }
    }
    if (next.size === this.active.size && [...next].every(id => this.active.has(id))) return
    this.active.clear()
    for (const id of next) this.active.add(id)
    for (const listener of this.listeners) listener()
  }
}

export const viewportSandboxPool = new ViewportSandboxPool(24)

const skipSubscription = () => () => {}

export function useViewportSandboxSlot(id: string, enabled = true) {
  const active = useSyncExternalStore(
    enabled ? viewportSandboxPool.subscribe : skipSubscription,
    () => enabled && viewportSandboxPool.isActive(id), () => false,
  )
  const actions = useMemo(() => ({
    join: (ratio?: number) => viewportSandboxPool.join(id, ratio),
    setHovered: (hovered: boolean) => viewportSandboxPool.setHovered(id, hovered),
    leave: () => viewportSandboxPool.leave(id),
  }), [id])
  useLayoutEffect(() => enabled ? actions.leave : undefined, [actions, enabled])
  return { active, ...actions }
}
