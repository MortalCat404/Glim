import tailwindSource from '@tailwindcss/browser?raw'
import { Component, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { gsap } from 'gsap'
import { MotionConfig } from 'motion/react'
import { captureStageSnapshot } from './capture.js'
import { compileAndEvaluateMotionCode, MotionCodeError } from './whitelist.js'
import { isHostMessage, listenForInit, type RenderMessage, type SandboxMessage } from './protocol.js'

// A tween or timeline wakes GSAP automatically. Plain canvases own their clock.
gsap.ticker.sleep()

// Keep the last rendered WebGL frame readable so live cover snapshots never
// capture a cleared transparent drawing buffer inside this opaque sandbox.
const rawGetContext = HTMLCanvasElement.prototype.getContext
HTMLCanvasElement.prototype.getContext = function getSandboxContext(
  this: HTMLCanvasElement,
  contextId: string,
  options?: Record<string, unknown>,
) {
  if (contextId === 'webgl' || contextId === 'webgl2' || contextId === 'experimental-webgl') {
    return rawGetContext.call(this, contextId, { ...(options ?? {}), preserveDrawingBuffer: true } as never)
  }
  return rawGetContext.call(this, contextId as never, options as never)
} as typeof HTMLCanvasElement.prototype.getContext

let tailwindStarted = false
function startTailwindIfNeeded(code: string) {
  if (tailwindStarted) return
  if (!code.includes('className') && !code.includes('classList')
    && !document.querySelector('#stage [class], #stage style[type="text/tailwindcss"]')) return
  // The pinned browser IIFE starts a compiler and document-wide observers on
  // evaluation. Bundle it as text to defer even parsing it for canvas previews.
  new Function(tailwindSource)()
  tailwindStarted = true
}

function Failure({ message }: { message: string }) {
  return <div id="failure" role="alert"><strong>Preview unavailable</strong><p>{message}</p></div>
}

class PreviewBoundary extends Component<
  { children: ReactNode; onFailure: (error: unknown) => void },
  { errorMessage: string | null }
> {
  override state = { errorMessage: null as string | null }

  static getDerivedStateFromError(error: unknown) {
    const message = error instanceof Error && error.message.trim()
      ? error.message.slice(0, 300)
      : 'The component stopped with a runtime error.'
    return { errorMessage: message }
  }

  override componentDidCatch(error: unknown) {
    this.props.onFailure(error)
  }

  override render() {
    return this.state.errorMessage
      ? <Failure message={this.state.errorMessage} />
      : this.props.children
  }
}

function bind(port: MessagePort, nonce: string) {
  const root = createRoot(document.getElementById('stage')!, { onCaughtError: () => {} })
  const stage = document.documentElement
  const send = (message: SandboxMessage, transfer?: Transferable[]) =>
    transfer?.length ? port.postMessage(message, transfer) : port.postMessage(message)
  let failed = false
  let generation = 0
  const suspended = new Set<Animation>()

  function report(error: unknown) {
    if (failed) return
    failed = true
    const message = error instanceof Error ? error.message.slice(0, 1024) : 'Motion preview failed.'
    send({ type: 'error', code: error instanceof MotionCodeError ? error.code : 'RUNTIME_ERROR', message })
  }

  function pause(paused: boolean) {
    stage.dataset.paused = String(paused)
    if (paused) {
      gsap.globalTimeline.pause()
      for (const animation of document.getAnimations()) {
        if (animation.playState === 'running') {
          animation.pause()
          suspended.add(animation)
        }
      }
    } else {
      gsap.globalTimeline.resume()
      for (const animation of suspended) animation.play()
      suspended.clear()
    }
  }

  function render({ code, theme, reducedMotion }: RenderMessage) {
    const start = performance.now()
    failed = false
    stage.dataset.theme = theme
    stage.dataset.reducedMotion = String(reducedMotion)
    const paused = stage.dataset.paused === 'true'
    try {
      flushSync(() => root.render(null))
      suspended.clear()
      gsap.globalTimeline.clear()
      const Preview = compileAndEvaluateMotionCode(code)
      const current = ++generation
      flushSync(() => root.render(
        <PreviewBoundary key={current} onFailure={report}>
          <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
            <Preview />
          </MotionConfig>
        </PreviewBoundary>,
      ))
      if (failed) return
      startTailwindIfNeeded(code)
      if (paused) pause(true)
      // Keep the host poster until initial effects and utility styles settle.
      requestAnimationFrame(() => {
        if (!failed && current === generation) send({ type: 'rendered', durationMs: performance.now() - start })
      })
    } catch (error) {
      report(error)
      const detail = error instanceof Error && error.message.trim()
        ? error.message.slice(0, 300)
        : 'Check the component export, imports and TSX syntax.'
      root.render(<Failure message={detail} />)
    }
  }

  function violation(event: SecurityPolicyViolationEvent) {
    send({
      type: 'csp-violation',
      blockedURI: event.blockedURI.slice(0, 2048),
      violatedDirective: event.violatedDirective.slice(0, 256),
    })
  }

  function runtimeError(event: ErrorEvent | PromiseRejectionEvent) {
    if (failed) return
    const reason = 'reason' in event ? event.reason : event.error
    report(reason)
    const detail = reason instanceof Error && reason.message.trim()
      ? reason.message.slice(0, 300)
      : 'The preview stopped with a runtime error.'
    root.render(<Failure message={detail} />)
  }

  function capture(requestId: string) {
    const current = generation
    if (failed) {
      send({ type: 'capture-failed', requestId, message: 'Preview failed to render.' })
      return
    }
    void captureStageSnapshot().then(bytes => {
      if (current !== generation) {
        send({ type: 'capture-failed', requestId, message: 'Preview changed during capture.' })
        return
      }
      send({ type: 'captured', requestId, mimeType: 'image/png', bytes }, [bytes.buffer])
    }).catch(error => {
      const message = error instanceof Error && error.message.trim()
        ? error.message.slice(0, 512) : 'Snapshot capture failed.'
      send({ type: 'capture-failed', requestId, message })
    })
  }

  function dispose() {
    generation++
    port.onmessage = null
    port.close()
    window.removeEventListener('pagehide', dispose)
    window.removeEventListener('error', runtimeError)
    window.removeEventListener('unhandledrejection', runtimeError)
    document.removeEventListener('securitypolicyviolation', violation)
    root.unmount()
    suspended.clear()
    gsap.globalTimeline.clear()
    gsap.ticker.sleep()
  }

  window.addEventListener('pagehide', dispose)
  window.addEventListener('error', runtimeError)
  window.addEventListener('unhandledrejection', runtimeError)
  document.addEventListener('securitypolicyviolation', violation)
  port.onmessage = ({ data, ports }: MessageEvent<unknown>) => {
    if (ports.length || !isHostMessage(data)) return
    switch (data.type) {
      case 'render': render(data); break
      case 'pause': pause(true); break
      case 'resume': pause(false); break
      case 'capture': capture(data.requestId); break
      case 'dispose': dispose(); break
    }
  }
  send({ type: 'ready', nonce })
}

listenForInit(window, bind)
