import '@tailwindcss/browser'
import { Component, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { gsap } from 'gsap'
import { MotionConfig } from 'motion/react'
import { compileAndEvaluateMotionCode, MotionCodeError } from './whitelist.js'
import { isHostMessage, listenForInit, type RenderMessage, type SandboxMessage } from './protocol.js'

function Failure({ message }: { message: string }) {
  return <div id="failure" role="alert"><strong>Preview unavailable</strong><p>{message}</p></div>
}

class PreviewBoundary extends Component<
  { children: ReactNode; onFailure: (error: unknown) => void },
  { failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    this.props.onFailure(error)
  }

  override render() {
    return this.state.failed
      ? <Failure message="The component stopped with a runtime error." />
      : this.props.children
  }
}

function bind(port: MessagePort, nonce: string) {
  const root = createRoot(document.getElementById('stage')!, { onCaughtError: () => {} })
  const stage = document.documentElement
  const send = (message: SandboxMessage) => port.postMessage(message)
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
      flushSync(() => root.render(
        <PreviewBoundary key={++generation} onFailure={report}>
          <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
            <Preview />
          </MotionConfig>
        </PreviewBoundary>,
      ))
      if (paused) pause(true)
      if (!failed) send({ type: 'rendered', durationMs: performance.now() - start })
    } catch (error) {
      report(error)
      root.render(<Failure message="Check the component export, imports and TSX syntax." />)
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
    report('reason' in event ? event.reason : event.error)
    root.render(<Failure message="The preview stopped with a runtime error." />)
  }

  function dispose() {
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
      case 'dispose': dispose(); break
    }
  }
  send({ type: 'ready', nonce })
}

listenForInit(window, bind)
