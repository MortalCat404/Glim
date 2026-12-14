export type InitMessage = { type: 'glim:sandbox:init'; nonce: string }
export type RenderMessage = {
  type: 'render'
  code: string
  theme: 'dark' | 'light'
  reducedMotion: boolean
}
export type HostMessage = RenderMessage | { type: 'pause' | 'resume' | 'dispose' }

export type SandboxErrorCode =
  | 'CODE_TOO_LARGE' | 'DISALLOWED_IMPORT' | 'COMPILE_ERROR' | 'RUNTIME_ERROR' | 'NO_COMPONENT'
export type SandboxMessage =
  | { type: 'ready'; nonce: string }
  | { type: 'rendered'; durationMs: number }
  | { type: 'error'; code: SandboxErrorCode; message: string }
  | { type: 'csp-violation'; blockedURI: string; violatedDirective: string }

export function isSandboxMessage(value: unknown): value is SandboxMessage
export function record(value: unknown): value is Record<string, unknown>
export function exact(value: Record<string, unknown>, ...keys: string[]): boolean
export function nonce(value: unknown): boolean
