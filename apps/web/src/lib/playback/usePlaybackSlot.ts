import { useLayoutEffect, useMemo, useRef, useSyncExternalStore, type PointerEvent } from 'react'
import { singleActiveSandbox } from '../../components/sandbox/single-active.js'
import { playbackCoordinator as coordinator, type PlaybackCallbacks } from './coordinator.js'

const skipSubscription = () => () => {}

/** Spread bind on the card. Use activateExplicit on the accessible play control. */
export function usePlaybackSlot(id: string, callbacks: PlaybackCallbacks, enabled = true) {
  const latest = useRef(callbacks)
  useLayoutEffect(() => { latest.current = callbacks })
  const active = useSyncExternalStore(
    enabled ? coordinator.subscribe : skipSubscription, () => enabled && coordinator.getSnapshot().activeId === id, () => false,
  )
  const actions = useMemo(() => {
    let visible = true
    const handlers: PlaybackCallbacks = {
      onPlay: () => latest.current.onPlay(),
      onPause: () => latest.current.onPause(),
      onRelease: () => latest.current.onRelease?.(),
    }
    const stop = () => coordinator.cancelHoverPlay(id)
    const requestHover = () => {
      if (visible && !document.hidden && coordinator.getSnapshot().activeId !== id) {
        coordinator.requestHoverPlay(id, handlers)
      }
    }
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
          const stopTarget = singleActiveSandbox.watchHoverTarget(element, () => {
            if (mounted) requestHover()
          })
          return () => {
            mounted = visible = false
            stopTarget()
            observer?.disconnect()
            coordinator.notifyOutOfViewport(id)
          }
        },
        onPointerEnter(event: PointerEvent) {
          if (event.pointerType !== 'touch') requestHover()
        },
        onPointerMove(event: PointerEvent) {
          if (event.pointerType !== 'touch') requestHover()
        },
        onPointerLeave: stop,
        onPointerCancel: stop,
      },
    }
  }, [id])
  return { active, ...actions }
}
