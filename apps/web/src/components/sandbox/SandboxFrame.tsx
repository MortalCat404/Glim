import { useId, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import {
  isSandboxMessage, type HostMessage, type InitMessage, type RenderMessage, type SandboxMessage,
} from '../../../../sandbox/src/wire.js'
import { validateSandboxOrigin } from './sandbox-config.js'
import { singleActiveSandbox, useSingleActiveSandbox } from './single-active.js'
import { viewportSandboxPool } from './viewport-pool.js'

export type SandboxEvent = Exclude<SandboxMessage, { type: 'ready' | 'captured' | 'capture-failed' }>
export type SandboxCaptureFn = () => Promise<File | null>
export type SandboxFrameProps = Omit<RenderMessage, 'type'> & {
  runnerUrl: string
  title?: string
  paused?: boolean
  interactive?: boolean
  fallback?: ReactNode
  captureRef?: MutableRefObject<SandboxCaptureFn | null> | undefined
  onEvent?: ((event: SandboxEvent) => void) | undefined
}

export function connectSandbox(frame: HTMLIFrameElement, props: SandboxFrameProps, unavailable: () => void) {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)),
    byte => byte.toString(16).padStart(2, '0')).join('')
  let source: Window | null = null
  let port: MessagePort | null = null
  let windowConfirmed = false
  let portConfirmed = false
  let ready = false
  let captureSeq = 0
  const pendingCaptures = new Map<string, { resolve: (file: File | null) => void; timer: number }>()
  const timeout = window.setTimeout(fail, 10_000)

  function settleCaptures() {
    for (const [key, entry] of pendingCaptures) {
      window.clearTimeout(entry.timer)
      pendingCaptures.delete(key)
      entry.resolve(null)
    }
  }

  function send(message: HostMessage) {
    if (ready && frame.contentWindow === source) port?.postMessage(message)
  }

  function render() {
    const { code, theme, reducedMotion } = props
    send({ type: 'render', code, theme, reducedMotion })
  }

  function confirm() {
    if (ready || !windowConfirmed || !portConfirmed) return
    window.clearTimeout(timeout)
    ready = true
    if (props.paused) send({ type: 'pause' })
    render()
  }

  function windowMessage(event: MessageEvent<unknown>) {
    if (!source || event.source !== frame.contentWindow || event.source !== source
      || event.origin !== 'null' || event.ports.length || !isSandboxMessage(event.data)
      || event.data.type !== 'ready' || event.data.nonce !== nonce) return
    window.removeEventListener('message', windowMessage)
    windowConfirmed = true
    confirm()
  }

  function portMessage(event: MessageEvent<unknown>) {
    if (event.currentTarget !== port || frame.contentWindow !== source || event.ports.length
      || !isSandboxMessage(event.data)) return
    if (event.data.type === 'ready') {
      if (event.data.nonce === nonce) {
        portConfirmed = true
        confirm()
      }
    } else if (ready) {
      if (event.data.type === 'captured' || event.data.type === 'capture-failed') {
        const entry = pendingCaptures.get(event.data.requestId)
        if (entry) {
          window.clearTimeout(entry.timer)
          pendingCaptures.delete(event.data.requestId)
          if (event.data.type === 'captured') {
            const copy = new Uint8Array(event.data.bytes.byteLength)
            copy.set(event.data.bytes)
            entry.resolve(new File([copy.buffer], 'motion-cover.png', { type: event.data.mimeType }))
          } else {
            entry.resolve(null)
          }
        }
        return
      }
      props.onEvent?.(event.data)
    }
  }

  function load() {
    // Never rebind after a navigation, even if the WindowProxy is unchanged.
    if (port || !frame.contentWindow) return fail()
    source = frame.contentWindow
    const channel = new MessageChannel()
    port = channel.port1
    port.onmessage = portMessage
    port.onmessageerror = fail
    window.addEventListener('message', windowMessage)
    // Opaque origins require "*". Only this challenge and a fresh port cross it.
    source.postMessage({ type: 'glim:sandbox:init', nonce } satisfies InitMessage, '*', [channel.port2])
  }

  function close() {
    window.clearTimeout(timeout)
    settleCaptures()
    window.removeEventListener('message', windowMessage)
    frame.removeEventListener('load', load)
    if (port) {
      send({ type: 'dispose' })
      port.onmessage = port.onmessageerror = null
      port.close()
      port = null
    }
    ready = false
  }

  function fail() {
    close()
    unavailable()
  }

  function capture(): Promise<File | null> {
    if (!ready || !port || frame.contentWindow !== source) return Promise.resolve(null)
    const requestId = `cap_${++captureSeq}_${Date.now().toString(36)}`
    return new Promise(resolve => {
      const timer = window.setTimeout(() => {
        if (pendingCaptures.delete(requestId)) resolve(null)
      }, 4000)
      pendingCaptures.set(requestId, { resolve, timer })
      send({ type: 'capture', requestId })
    })
  }

  frame.addEventListener('load', load)
  return {
    close,
    capture,
    update(next: SandboxFrameProps) {
      const previous = props
      props = next
      if (previous.paused !== next.paused) send({ type: next.paused ? 'pause' : 'resume' })
      if (previous.code !== next.code || previous.theme !== next.theme
        || previous.reducedMotion !== next.reducedMotion) render()
    },
  }
}

function BoundFrame(props: SandboxFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const connection = useRef<ReturnType<typeof connectSandbox> | null>(null)
  const [failed, setFailed] = useState(false)
  const [rendered, setRendered] = useState(false)
  // BoundFrame is keyed by runner + source. A fresh realm always starts hidden
  // over its poster and can reveal itself only through the confirmed port.
  const bound = props.interactive === false ? {
    ...props, onEvent(event: SandboxEvent) {
      if (event.type === 'rendered' || event.type === 'error') setRendered(event.type === 'rendered')
      props.onEvent?.(event)
    },
  } : props

  useLayoutEffect(() => {
    if (!frame.current) return
    const bridge = connectSandbox(frame.current, bound, () => setFailed(true))
    connection.current = bridge
    if (props.captureRef) props.captureRef.current = bridge.capture
    return () => {
      if (props.captureRef && props.captureRef.current === bridge.capture) props.captureRef.current = null
      connection.current = null
      bridge.close()
    }
  }, [props.runnerUrl, props.captureRef])
  useLayoutEffect(() => { connection.current?.update(bound) })

  return failed ? props.fallback : (
    <iframe
      ref={frame}
      src={props.runnerUrl}
      title={props.title ?? 'Interactive motion preview'}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      data-rendered={rendered || undefined}
      style={{
        display: 'block', width: '100%', height: '100%',
        minHeight: props.interactive === false ? 0 : '12rem', border: 0,
        ...(props.interactive === false ? { pointerEvents: 'none' } : {}),
      }}
    />
  )
}

function validRunner(url: string) {
  if (typeof window === 'undefined' || !URL.canParse(url)) return false
  const config = validateSandboxOrigin(window.location.origin, new URL(url).origin)
  return config.enabled && config.runnerUrl === url
}

// Independent editor embeds must acquire the same global slot as gallery cards.
function StandaloneFrame(props: SandboxFrameProps) {
  const { active, activateImmediate } = useSingleActiveSandbox(useId())
  useLayoutEffect(activateImmediate, [activateImmediate])
  return active ? <BoundFrame key={props.code} {...props} /> : props.fallback
}

export function SandboxFrame({ ownerId, pooled = false, ...props }: SandboxFrameProps & {
  ownerId?: string
  pooled?: boolean
}) {
  if (!validRunner(props.runnerUrl)) return props.fallback
  if (ownerId === undefined) return <StandaloneFrame key={props.runnerUrl} {...props} />
  // Snippets can mutate globals. A source change must create a fresh realm.
  const allowed = pooled ? viewportSandboxPool.isActive(ownerId) : singleActiveSandbox.isActive(ownerId)
  return allowed
    ? <BoundFrame key={props.runnerUrl + '\n' + props.code} {...props} />
    : props.fallback
}
