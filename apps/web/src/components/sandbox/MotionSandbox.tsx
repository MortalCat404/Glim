import { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { SandboxFallback, type MotionPreview } from './SandboxFallback.js'
import { SandboxFrame, type SandboxEvent } from './SandboxFrame.js'
import { validateSandboxOrigin } from './sandbox-config.js'
import { useSingleActiveSandbox } from './single-active.js'

export interface MotionSandboxProps extends MotionPreview {
  appOrigin?: string
  sandboxOrigin?: string | null
  mode?: 'hover' | 'immediate'
  theme?: 'dark' | 'light'
  reducedMotion?: boolean
  paused?: boolean
  className?: string
  onEvent?: (event: SandboxEvent) => void
}

const query = '(prefers-reduced-motion: reduce)'
function watchMotionPreference(notify: () => void) {
  const media = window.matchMedia?.(query)
  media?.addEventListener('change', notify)
  return () => media?.removeEventListener('change', notify)
}

export function MotionSandbox({
  appOrigin = typeof window === 'undefined' ? '' : window.location.origin,
  sandboxOrigin, mode = 'hover', theme = 'dark', reducedMotion = false,
  paused = false, className, onEvent, ...asset
}: MotionSandboxProps) {
  const config = validateSandboxOrigin(appOrigin, sandboxOrigin)
  const code = asset.motionCode
  const runnable = config.enabled && asset.motionKind === 'CODE' && !!code?.trim()
  const prefersReduced = useSyncExternalStore(
    watchMotionPreference, () => window.matchMedia?.(query).matches ?? false, () => true,
  )
  const reduced = reducedMotion || prefersReduced
  const stage = useRef<HTMLDivElement>(null)
  const visible = useRef(true)
  // A detail view and a gallery card may show the same asset concurrently.
  // Mount identity, never the asset ID, controls ownership.
  const ownerId = useId()
  const { active, requestActivate, activateImmediate, deactivate } = useSingleActiveSandbox(ownerId)

  useLayoutEffect(() => {
    const element = stage.current
    if (!element || !runnable) return
    let mounted = true
    function update(inView: boolean) {
      if (!mounted) return
      visible.current = inView
      if (!inView) deactivate()
      else if (mode === 'immediate' && !reduced) activateImmediate()
    }
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(
      entries => { for (const entry of entries) update(entry.isIntersecting) },
    )
    if (observer) observer.observe(element)
    else update(true)
    return () => {
      mounted = false
      observer?.disconnect()
      deactivate()
    }
  }, [runnable, reduced, mode, activateImmediate, deactivate])

  const playing = runnable && active
  return (
    <div ref={stage} className={className} data-theme={theme}
      onPointerEnter={event => {
        if (runnable && mode === 'hover' && !reduced && !paused && visible.current
          && event.pointerType !== 'touch') requestActivate()
      }}
      onPointerLeave={mode === 'hover' ? deactivate : undefined}
      onPointerCancel={mode === 'hover' ? deactivate : undefined}
    >
      {playing && config.enabled && code ? (
        <SandboxFrame ownerId={ownerId} runnerUrl={config.runnerUrl} code={code} theme={theme}
          reducedMotion={reduced} paused={paused} onEvent={onEvent}
          fallback={<SandboxFallback {...asset} reason="UNAVAILABLE" />} />
      ) : (
        <SandboxFallback {...asset} reason={!config.enabled ? config.reason
          : reduced ? 'REDUCED_MOTION' : 'IDLE'} />
      )}
      {runnable && (
        <button type="button" className="mt-2 cursor-pointer rounded-md border border-current/20 px-3 py-1 text-sm"
          onClick={() => {
            if (playing) deactivate()
            else if (visible.current) activateImmediate()
          }}>
          {playing ? 'Stop preview' : 'Play preview'}
        </button>
      )}
    </div>
  )
}
