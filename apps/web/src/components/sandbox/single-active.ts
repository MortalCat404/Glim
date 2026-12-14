import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'

type ActivationOptions = { delayMs?: number }

/** One pending hover and one mounted owner across gallery and detail previews. */
export class SingleActiveSandboxController {
  private current: string | null = null
  private pending: { id: string; timer: ReturnType<typeof setTimeout> } | undefined
  private readonly listeners = new Set<() => void>()

  get activeId() { return this.current }

  isActive(id: string) { return this.current === id }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  requestActivate(id: string, { delayMs = 150 }: ActivationOptions = {}) {
    this.cancelPending()
    if (this.isActive(id)) return
    if (delayMs <= 0) return this.activateImmediate(id)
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
    this.cancelPending()
    this.setActive(null)
  }

  private cancelPending() {
    if (this.pending) clearTimeout(this.pending.timer)
    this.pending = undefined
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
