import { exact, nonce, record, type HostMessage, type InitMessage, type SandboxMessage } from './wire.js'
export { isSandboxMessage } from './wire.js'
export type * from './wire.js'

export function isInitMessage(value: unknown): value is InitMessage {
  return record(value) && value.type === 'glim:sandbox:init' && exact(value, 'nonce') && nonce(value.nonce)
}

export function isHostMessage(value: unknown): value is HostMessage {
  if (!record(value)) return false
  switch (value.type) {
    case 'render':
      // Size and empty input are diagnosed by the compiler, not silently dropped.
      return exact(value, 'code', 'theme', 'reducedMotion') && typeof value.code === 'string'
        && (value.theme === 'dark' || value.theme === 'light') && typeof value.reducedMotion === 'boolean'
    case 'pause':
    case 'resume':
    case 'dispose':
      return exact(value)
    case 'capture':
      return exact(value, 'requestId') && nonce(value.requestId)
    default:
      return false
  }
}

export function listenForInit(target: Window, bind: (port: MessagePort, nonce: string) => void) {
  function initialize(event: MessageEvent<unknown>) {
    const port = event.ports[0]
    if (target.parent === target || target.origin !== 'null' || event.source !== target.parent
      || !/^https?:\/\//.test(event.origin) || !isInitMessage(event.data)
      || !port || event.ports.length !== 1) return

    target.removeEventListener('message', initialize)
    // MessagePort events have no Window source. Echo the challenge to the exact
    // parent once for source verification before confirming on the private port.
    const { nonce } = event.data
    target.parent.postMessage({ type: 'ready', nonce } satisfies SandboxMessage, event.origin)
    bind(port, nonce)
  }

  target.addEventListener('message', initialize)
}
