import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useOptionalLocale } from '../../i18n/locale.js'
import { useOptionalTheme } from '../../styles/theme.js'
import { SandboxFallback, type MotionPreview } from './SandboxFallback.js'
import { SandboxFrame, type SandboxEvent } from './SandboxFrame.js'
import { validateSandboxOrigin } from './sandbox-config.js'
import { useSingleActiveSandbox } from './single-active.js'
import { useViewportSandboxSlot } from './viewport-pool.js'

export interface MotionSandboxProps extends MotionPreview {
  appOrigin?: string
  sandboxOrigin?: string | null
  mode?: 'hover' | 'immediate' | 'viewport'
  compact?: boolean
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
  sandboxOrigin, mode = 'hover', compact = false, theme, reducedMotion = false,
  paused = false, className, onEvent, ...asset
}: MotionSandboxProps) {
  const locale = useOptionalLocale()
  const activeTheme = theme ?? useOptionalTheme()
  const config = validateSandboxOrigin(appOrigin, sandboxOrigin)
  const code = asset.motionCode
  const runnable = config.enabled && asset.motionKind === 'CODE' && !!code?.trim()
  const prefersReduced = useSyncExternalStore(
    watchMotionPreference, () => window.matchMedia?.(query).matches ?? false, () => true,
  )
  const reduced = reducedMotion || prefersReduced
  const stage = useRef<HTMLDivElement>(null)
  const visible = useRef(true)
  const [replayKey, setReplayKey] = useState(0)
  const [manualPaused, setManualPaused] = useState(false)
  const [showSource, setShowSource] = useState(false)
  // A detail view and a gallery card may show the same asset concurrently.
  // Mount identity, never the asset ID, controls ownership.
  const ownerId = useId()
  const single = useSingleActiveSandbox(ownerId)
  const pooled = useViewportSandboxSlot(ownerId)
  const isViewport = mode === 'viewport'

  useLayoutEffect(() => {
    const element = stage.current
    if (!element || !runnable) return
    let mounted = true
    function update(inView: boolean, ratio = 1) {
      if (!mounted) return
      visible.current = inView
      if (isViewport) {
        if (inView && !reduced && !paused) pooled.join(ratio)
        else pooled.leave()
        return
      }
      if (!inView) single.deactivate()
      else if (mode === 'immediate' && !reduced) single.activateImmediate()
    }
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(
      entries => { for (const entry of entries) update(entry.isIntersecting, entry.intersectionRatio) },
      isViewport ? { rootMargin: '0px', threshold: [0, 0.25, 0.75] } : undefined,
    )
    if (observer) observer.observe(element)
    else update(true, 1)
    return () => {
      mounted = false
      observer?.disconnect()
      if (isViewport) pooled.leave()
      else single.deactivate()
    }
  }, [runnable, reduced, paused, mode, isViewport, pooled.join, pooled.leave, single.activateImmediate, single.deactivate])

  const playing = runnable && (isViewport ? pooled.active : single.active)
  const effectivePaused = paused || manualPaused
  const stopLabel = locale === 'zh-CN' ? '停止预览' : 'Stop preview'
  const playLabel = locale === 'zh-CN' ? '播放预览' : 'Play preview'
  const pauseLabel = locale === 'zh-CN' ? '暂停' : 'Pause'
  const resumeLabel = locale === 'zh-CN' ? '继续' : 'Resume'
  const replayLabel = locale === 'zh-CN' ? '重播' : 'Replay'
  const sourceLabel = locale === 'zh-CN' ? (showSource ? '收起源码' : '查看源码') : (showSource ? 'Hide source' : 'View source')

  return (
    <div ref={stage} className={className} data-theme={activeTheme} data-compact={compact || undefined}
      onPointerEnter={event => {
        if (isViewport && runnable && !reduced && !paused) pooled.setHovered(true)
        else if (runnable && mode === 'hover' && !reduced && !paused && visible.current
          && event.pointerType !== 'touch') single.requestActivate()
      }}
      onPointerLeave={isViewport ? () => pooled.setHovered(false) : mode === 'hover' ? single.deactivate : undefined}
      onPointerCancel={isViewport ? () => pooled.setHovered(false) : mode === 'hover' ? single.deactivate : undefined}
    >
      {playing && config.enabled && code ? (
        <div className="ms-stage-frame">
          <SandboxFrame key={replayKey} ownerId={ownerId} pooled={isViewport} interactive={!compact}
            runnerUrl={config.runnerUrl} code={code} theme={activeTheme}
            reducedMotion={reduced} paused={effectivePaused} onEvent={onEvent}
            fallback={<SandboxFallback {...asset} reason="UNAVAILABLE" />} />
        </div>
      ) : compact ? (
        <div className="gl-motion-idle" aria-hidden={!reduced}>
          {reduced && <span>{locale === 'zh-CN' ? '已减弱动态效果' : 'Reduced motion'}</span>}
        </div>
      ) : (
        <SandboxFallback {...asset} reason={!config.enabled ? config.reason
          : reduced ? 'REDUCED_MOTION' : 'IDLE'} />
      )}
      {runnable && !compact && (
        <div className="ms-sandbox-bar">
          <button type="button" className="btn sm"
            onClick={() => {
              if (isViewport) {
                if (playing) pooled.leave()
                else if (visible.current) pooled.join()
              } else {
                if (playing) single.deactivate()
                else if (visible.current) single.activateImmediate()
              }
            }}>
            {playing ? stopLabel : playLabel}
          </button>
          {playing && (
            <>
              <button type="button" className="btn sm ghost"
                onClick={() => setManualPaused(v => !v)}>
                {effectivePaused ? resumeLabel : pauseLabel}
              </button>
              <button type="button" className="btn sm ghost"
                onClick={() => { setManualPaused(false); setReplayKey(k => k + 1) }}>
                {replayLabel}
              </button>
            </>
          )}
          {code?.trim() && (
            <button type="button" className="btn sm ghost ms-source-toggle"
              aria-expanded={showSource} onClick={() => setShowSource(v => !v)}>
              {sourceLabel}
            </button>
          )}
        </div>
      )}
      {!compact && playing && showSource && code?.trim() && (
        <pre role="region" aria-label={locale === 'zh-CN' ? '动效源码' : 'Motion source'} tabIndex={0}
          className="ms-source-code">
          <code>{code}</code>
        </pre>
      )}
    </div>
  )
}
