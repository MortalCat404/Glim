// Pure wire guard shared by two independently compiled apps. Keep this module
// dependency-free so the host never pulls in the evaluator or motion libraries.
// @ts-check
/** @type {readonly import('./wire.js').SandboxErrorCode[]} */
const errorCodes = [
  'CODE_TOO_LARGE', 'DISALLOWED_IMPORT', 'COMPILE_ERROR', 'RUNTIME_ERROR', 'NO_COMPONENT',
]

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function record(value) {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

/** @param {Record<string, unknown>} value @param {string[]} keys */
export function exact(value, ...keys) {
  return Object.hasOwn(value, 'type') && Reflect.ownKeys(value).length === keys.length + 1
    && keys.every(key => Object.hasOwn(value, key))
}

/** @param {unknown} value */
export function nonce(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
}

/** @param {unknown} value @returns {value is import('./wire.js').SandboxMessage} */
export function isSandboxMessage(value) {
  if (!record(value)) return false
  switch (value.type) {
    case 'ready':
      return exact(value, 'nonce') && nonce(value.nonce)
    case 'rendered':
      return exact(value, 'durationMs') && typeof value.durationMs === 'number'
        && Number.isFinite(value.durationMs) && value.durationMs >= 0
    case 'error':
      return exact(value, 'code', 'message') && errorCodes.some(code => code === value.code)
        && typeof value.message === 'string' && value.message.length <= 1024
    case 'csp-violation':
      return exact(value, 'blockedURI', 'violatedDirective')
        && typeof value.blockedURI === 'string' && value.blockedURI.length <= 2048
        && typeof value.violatedDirective === 'string' && value.violatedDirective.length <= 256
    case 'captured':
      return exact(value, 'requestId', 'mimeType', 'bytes')
        && nonce(value.requestId)
        && value.mimeType === 'image/png'
        && value.bytes instanceof Uint8Array
        && value.bytes.byteLength > 0 && value.bytes.byteLength <= 10 * 1024 * 1024
    case 'capture-failed':
      return exact(value, 'requestId', 'message')
        && nonce(value.requestId)
        && typeof value.message === 'string' && value.message.length <= 512
    default:
      return false
  }
}
