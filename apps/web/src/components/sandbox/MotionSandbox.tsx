import { Code2, Pause, Play } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactNode } from 'react'
import { useOptionalLocale } from '../../i18n/locale.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { useOptionalTheme } from '../../styles/theme.js'
import { SandboxFallback, type MotionPreview } from './SandboxFallback.js'
import { SandboxFrame, type SandboxCaptureFn, type SandboxEvent } from './SandboxFrame.js'
import { validateSandboxOrigin } from './sandbox-config.js'
import { singleActiveSandbox, useSingleActiveSandbox } from './single-active.js'
import { useViewportSandboxSlot } from './viewport-pool.js'

export interface MotionSandboxProps extends MotionPreview {
  appOrigin?: string
  sandboxOrigin?: string | null
  mode?: 'hover' | 'immediate' | 'viewport'
  controls?: 'full' | 'detail'
  compact?: boolean
  compactStageWidth?: number
  theme?: 'dark' | 'light'
  reducedMotion?: boolean
  paused?: boolean
  className?: string
  captureRef?: MutableRefObject<SandboxCaptureFn | null> | undefined
  onEvent?: (event: SandboxEvent) => void
  /** Mount a code loader only for the active owner, never for idle covers. */
  renderWithCode?: (frame: (code: string) => ReactNode) => ReactNode
}

// The coordinator already owns the application's one media-query listener.
const motionPreference = () => playbackCoordinator.getSnapshot().reducedMotion
const hoverTargets = new Map<Element, (inView: boolean) => void>()
let hoverObserver: IntersectionObserver | undefined
function observeHover(element: Element, update: (inView: boolean) => void) {
  if (typeof IntersectionObserver === 'undefined') return
  hoverObserver ??= new IntersectionObserver(entries => {
    for (const entry of entries) hoverTargets.get(entry.target)?.(entry.isIntersecting)
  })
  hoverTargets.set(element, update)
  hoverObserver.observe(element)
  return () => {
    hoverTargets.delete(element)
    hoverObserver?.unobserve(element)
  }
}

export function MotionSandbox({
  appOrigin = typeof window === 'undefined' ? '' : window.location.origin,
  sandboxOrigin, mode = 'hover', controls = 'full', compact = false, compactStageWidth = 760, theme, reducedMotion = false,
  paused = false, className, captureRef, onEvent, renderWithCode, ...asset
}: MotionSandboxProps) {
  const locale = useOptionalLocale()
  const currentTheme = useOptionalTheme()
  const activeTheme = theme ?? currentTheme
  const config = useMemo(() => validateSandboxOrigin(appOrigin, sandboxOrigin), [appOrigin, sandboxOrigin])
  const code = asset.motionCode
  const runnable = config.enabled && asset.motionKind === 'CODE' && (!!code?.trim() || !!renderWithCode)
  const prefersReduced = useSyncExternalStore(
    playbackCoordinator.subscribe, motionPreference, () => true,
  )
  const reduced = reducedMotion || prefersReduced
  const stage = useRef<HTMLDivElement>(null)
  const visible = useRef(true)
  const canHoverRef = useRef(false)
  canHoverRef.current = runnable && mode === 'hover' && !reduced && !paused
  const [replayKey, setReplayKey] = useState(0)
  const [manualPaused, setManualPaused] = useState(false)
  const [showSource, setShowSource] = useState(false)
  const [compactBox, setCompactBox] = useState<{ w: number; h: number } | null>(null)
  // A detail view and a gallery card may show the same asset concurrently.
  // Mount identity, never the asset ID, controls ownership.
  const ownerId = useId()
  const single = useSingleActiveSandbox(ownerId)
  const isViewport = mode === 'viewport'
  const pooled = useViewportSandboxSlot(ownerId, isViewport)
  const viewportPaused = isViewport && paused

  useLayoutEffect(() => {
    const element = stage.current
    if (!element || !runnable) return
    let mounted = true
    function update(inView: boolean, ratio = 1) {
      if (!mounted) return
      visible.current = inView
      if (isViewport) {
        if (inView && !reduced && !viewportPaused) pooled.join(ratio)
        else pooled.leave()
        return
      }
      if (!inView) single.deactivate()
      else if (mode === 'immediate' && !reduced) single.activateImmediate()
    }
    if (mode === 'hover') {
      const stop = observeHover(element, update)
      const stopTarget = singleActiveSandbox.watchHoverTarget(element, () => {
        if (mounted && canHoverRef.current && visible.current && !document.hidden
          && !playbackCoordinator.getSnapshot().detailOwnerId) {
          single.requestActivate()
        }
      }, ownerId)
      return () => { mounted = false; stop?.(); stopTarget(); single.deactivate() }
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
  }, [runnable, reduced, viewportPaused, mode, isViewport, ownerId, pooled.join, pooled.leave, single.activateImmediate, single.deactivate, single.requestActivate])

  const playing = runnable && (isViewport ? pooled.active : single.active)
  useLayoutEffect(() => {
    if (!compact || !playing || !stage.current) { setCompactBox(null); return }
    const element = stage.current
    const measure = () => {
      const rect = element.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setCompactBox(prev => prev && Math.abs(prev.w - rect.width) < 1 && Math.abs(prev.h - rect.height) < 1
          ? prev : { w: rect.width, h: rect.height })
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(element)
    return () => ro.disconnect()
  }, [compact, playing])
  useLayoutEffect(() => {
    if (!playing || mode !== 'hover') return
    const stopHidden = () => { if (document.hidden) single.deactivate() }
    document.addEventListener('visibilitychange', stopHidden)
    stopHidden()
    return () => document.removeEventListener('visibilitychange', stopHidden)
  }, [playing, mode, single.deactivate])
  const effectivePaused = paused || manualPaused
  const isDetailControls = controls === 'detail'
  const stopLabel = locale === 'zh-CN' ? '停止预览' : 'Stop preview'
  const playLabel = locale === 'zh-CN' ? '播放预览' : 'Play preview'
  const pauseLabel = locale === 'zh-CN' ? '暂停' : 'Pause'
  const resumeLabel = locale === 'zh-CN' ? '继续' : 'Resume'
  const replayLabel = locale === 'zh-CN' ? '重播' : 'Replay'
  const liveLabel = locale === 'zh-CN' ? '交互沙箱预览' : 'Live Interactive Sandbox'
  const sourceLabel = locale === 'zh-CN' ? (showSource ? '收起源码' : '查看源码') : (showSource ? 'Hide source' : 'View source')

  const isRunning = playing && !effectivePaused
  function toggleDetailPause() {
    if (!playing) {
      setManualPaused(false)
      if (isViewport) {
        if (visible.current) pooled.join()
      } else if (visible.current) {
        single.activateImmediate()
      }
      return
    }
    setManualPaused(v => !v)
  }

  const compactFrameStyle = (() => {
    if (!compact || !compactBox || compactBox.w >= compactStageWidth) return undefined
    const scale = compactBox.w / compactStageWidth
    const virtualH = Math.max(1, Math.round(compactBox.h / scale))
    return {
      width: compactStageWidth,
      height: virtualH,
      right: 'auto',
      bottom: 'auto',
      transform: `scale(${scale})`,
      transformOrigin: '0 0',
    } as const
  })()

  const frame = (source: string) => config.enabled && (
    <div className="ms-stage-frame" style={compactFrameStyle}>
      <SandboxFrame key={replayKey} ownerId={ownerId} pooled={isViewport} interactive={!compact}
        runnerUrl={config.runnerUrl} code={source} theme={activeTheme}
        reducedMotion={reduced} paused={effectivePaused} captureRef={captureRef} onEvent={onEvent}
        fallback={compact ? null : <SandboxFallback {...asset} reason="UNAVAILABLE" />} />
    </div>
  )
  return (
    <div ref={stage} className={className} data-theme={activeTheme} data-compact={compact || undefined}
      onPointerEnter={event => {
        if (isViewport && runnable && !reduced && !paused) pooled.setHovered(true)
        else if (canHoverRef.current && visible.current
          && !document.hidden && !playbackCoordinator.getSnapshot().detailOwnerId
          && event.pointerType !== 'touch') single.requestActivate()
      }}
      onPointerMove={event => {
        if (canHoverRef.current && visible.current && !single.active
          && !document.hidden && !playbackCoordinator.getSnapshot().detailOwnerId
          && event.pointerType !== 'touch') single.requestActivate()
      }}
      onPointerLeave={isViewport ? () => pooled.setHovered(false) : mode === 'hover' ? single.deactivate : undefined}
      onPointerCancel={isViewport ? () => pooled.setHovered(false) : mode === 'hover' ? single.deactivate : undefined}
    >
      {compact ? (
        <>
          {asset.preview}
          {playing ? (code?.trim() ? frame(code) : renderWithCode?.(frame)) : null}
        </>
      ) : (
        <div className="ms-stage-shell">
          {playing ? (code?.trim() ? frame(code) : renderWithCode?.(frame)) : (
            <SandboxFallback {...asset} reason={!config.enabled ? config.reason
              : reduced ? 'REDUCED_MOTION' : 'IDLE'} />
          )}
          {runnable && isDetailControls && (
            <>
              <div className="dstage-hud">
                <button
                  type="button"
                  className="dstage-play"
                  aria-label={isRunning ? pauseLabel : resumeLabel}
                  title={isRunning ? pauseLabel : resumeLabel}
                  onClick={toggleDetailPause}
                >
                  {isRunning ? <Pause /> : <Play />}
                </button>
                <span className="dstage-hud-lbl">
                  <Code2 />
                  <span>{liveLabel}</span>
                </span>
              </div>
              {code?.trim() && (
                <button
                  type="button"
                  className="dstage-src-btn"
                  aria-expanded={showSource}
                  onClick={() => setShowSource(v => !v)}
                >
                  <Code2 />
                  <span>{sourceLabel}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
      {runnable && !compact && !isDetailControls && (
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
      {!compact && showSource && code?.trim() && (isDetailControls || playing) && (
        <pre role="region" aria-label={locale === 'zh-CN' ? '动效源码' : 'Motion source'} tabIndex={0}
          className="ms-source-code">
          <code>{code}</code>
        </pre>
      )}
    </div>
  )
}
