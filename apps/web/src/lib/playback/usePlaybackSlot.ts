import { useLayoutEffect, useMemo, useRef, useSyncExternalStore, type PointerEvent } from 'react'
import { playbackCoordinator as coordinator, type PlaybackCallbacks } from './coordinator.js'

/** Spread bind on the card. Use activateExplicit on the accessible play control. */
export function usePlaybackSlot(id: string, callbacks: PlaybackCallbacks) {
  const latest = useRef(callbacks)
  useLayoutEffect(() => { latest.current = callbacks })
  const active = useSyncExternalStore(
    coordinator.subscribe, () => coordinator.getSnapshot().activeId === id, () => false,
  )
  const actions = useMemo(() => {
    let visible = true
    const handlers: PlaybackCallbacks = {
      onPlay: () => latest.current.onPlay(),
      onPause: () => latest.current.onPause(),
      onRelease: () => latest.current.onRelease?.(),
    }
    const stop = () => coordinator.cancelHoverPlay(id)
    return {
      activateExplicit: () => { if (visible) coordinator.activateExplicit(id, handlers) },
      stop,
      bind: {
        ref(element: HTMLElement | null) {
          if (!element) return
          let mounted = true
          visible = true
          const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
            if (!mounted) return
            for (const entry of entries) {
              visible = entry.isIntersecting
              if (!visible) coordinator.notifyOutOfViewport(id)
            }
          })
          observer?.observe(element)
          return () => {
            mounted = visible = false
            observer?.disconnect()
            coordinator.notifyOutOfViewport(id)
          }
        },
        onPointerEnter(event: PointerEvent) {
          if (visible && event.pointerType !== 'touch') coordinator.requestHoverPlay(id, handlers)
        },
        onPointerLeave: stop,
        onPointerCancel: stop,
      },
    }
  }, [id])
  return { active, ...actions }
}
