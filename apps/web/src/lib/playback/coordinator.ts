import { singleActiveSandbox } from '../../components/sandbox/single-active.js'

export interface PlaybackCallbacks {
  onPlay(): void
  onPause(): void
  onRelease?(): void
}

interface Slot {
  id: string
  callbacks: PlaybackCallbacks
}

export interface PlaybackSnapshot {
  readonly activeId: string | null
  readonly pendingId: string | null
  readonly detailOwnerId: string | null
  readonly reducedMotion: boolean
}

export const HOVER_DELAY_MS = 150

/** No clock runs between pointer, visibility, dialog and motion-preference events. */
export class PlaybackCoordinator {
  private active: (Slot & { explicit: boolean }) | undefined
  private pending: (Slot & { timer: ReturnType<typeof setTimeout> }) | undefined
  // A paused card can still own a decoder until it leaves the viewport.
  private readonly releases = new Map<string, () => void>()
  private readonly owners = new Set<string>()
  private readonly listeners = new Set<() => void>()
  private snapshot: PlaybackSnapshot

  constructor(private readonly preference = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')) {
    this.snapshot = { activeId: null, pendingId: null, detailOwnerId: null, reducedMotion: !!preference?.matches }
    preference?.addEventListener('change', this.onMotionChange)
  }

  readonly getSnapshot = () => this.snapshot
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  requestHoverPlay(id: string, callbacks: PlaybackCallbacks) {
    if (this.owners.size || this.snapshot.reducedMotion || this.pending?.id === id) return
    this.clearPending()
    if (this.active?.id !== id) {
      this.rememberRelease(id, callbacks)
      const timer = setTimeout(() => {
        this.pending = undefined
        this.play(id, callbacks, false)
      }, HOVER_DELAY_MS)
      this.pending = { id, callbacks, timer }
    }
    this.publish()
  }

  activateExplicit(id: string, callbacks: PlaybackCallbacks) {
    if (this.owners.size) return
    this.clearPending()
    this.rememberRelease(id, callbacks)
    this.play(id, callbacks, true)
  }

  cancelHoverPlay(id: string) {
    if (this.pending?.id === id) this.clearPending()
    if (this.active?.id === id) this.pause()
    this.publish()
  }

  notifyOutOfViewport(id: string) {
    const release = this.releases.get(id)
    this.releases.delete(id)
    this.cancelHoverPlay(id)
    release?.()
  }

  enterDetailMutex(ownerId: string) {
    if (this.owners.has(ownerId)) return
    this.owners.add(ownerId)
    this.clearPending()
    this.pause()
    singleActiveSandbox.pauseAll()
    this.publish()
  }

  exitDetailMutex(ownerId: string) {
    if (this.owners.delete(ownerId)) this.publish()
  }

  dispose() {
    this.preference?.removeEventListener('change', this.onMotionChange)
    this.clearPending()
    this.pause()
    for (const release of this.releases.values()) release()
    this.releases.clear()
    this.owners.clear()
    this.publish()
    this.listeners.clear()
  }

  private readonly onMotionChange = (event: MediaQueryListEvent) => {
    if (event.matches) {
      this.clearPending()
      if (!this.active?.explicit) this.pause()
    }
    this.publish(event.matches)
  }

  private rememberRelease(id: string, callbacks: PlaybackCallbacks) {
    if (callbacks.onRelease) this.releases.set(id, () => callbacks.onRelease?.())
  }

  private clearPending() {
    if (this.pending) clearTimeout(this.pending.timer)
    this.pending = undefined
  }

  private pause() {
    const previous = this.active
    this.active = undefined
    previous?.callbacks.onPause()
  }

  private play(id: string, callbacks: PlaybackCallbacks, explicit: boolean) {
    if (this.active?.id === id) {
      this.active.explicit ||= explicit
    } else {
      this.pause()
      // A pause callback may itself have opened a detail view or acquired a slot.
      if (!this.active && !this.owners.size && (explicit || !this.snapshot.reducedMotion)) {
        this.active = { id, callbacks, explicit }
        callbacks.onPlay()
      }
    }
    this.publish()
  }

  private publish(reducedMotion = this.snapshot.reducedMotion) {
    const activeId = this.active?.id ?? null
    const pendingId = this.pending?.id ?? null
    const detailOwnerId = [...this.owners].at(-1) ?? null
    const previous = this.snapshot
    if (activeId === previous.activeId && pendingId === previous.pendingId
      && detailOwnerId === previous.detailOwnerId && reducedMotion === previous.reducedMotion) return
    this.snapshot = { activeId, pendingId, detailOwnerId, reducedMotion }
    for (const listener of this.listeners) listener()
  }
}

export const playbackCoordinator = new PlaybackCoordinator()
