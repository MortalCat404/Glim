// On a fresh checkout tsc runs before the Vite plugin. Once generated, the
// concrete Paraglide declarations take precedence over this text-only catalog.
declare module '*/paraglide/messages.js' {
  type Key = keyof typeof import('../../messages/zh-CN.json')
  export const m: Record<Key, (inputs: object, options: { locale: import('@glim/contracts').Locale }) => string>
}
