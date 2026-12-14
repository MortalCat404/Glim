import { z } from 'zod'

export const appOriginSchema = z.url({ protocol: /^https?$/ }).refine(value => {
  const url = new URL(value)
  return value === url.origin && (url.protocol === 'https:' ||
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost'))
}, 'APP_ORIGIN must be a canonical HTTPS origin or a local development origin')

export interface AuthConfig {
  appOrigin: string
  authSecret: string
  trustProxy?: boolean
}

export function loadConfig(env = process.env) {
  return {
    appOrigin: appOriginSchema.parse(env.APP_ORIGIN),
    authSecret: z.string().min(32).parse(env.AUTH_SECRET),
    port: z.coerce.number().int().min(1).max(65535).default(3000).parse(env.PORT),
    trustProxy: env.TRUST_PROXY === 'true',
    accelMode: z.enum(['direct', 'nginx']).default('direct').parse(env.MEDIA_ACCEL_MODE),
  }
}
