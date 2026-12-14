import type { GlimDb } from '@glim/db'
import type { Auth } from 'better-auth'
import { Hono, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { ZodError } from 'zod'
import { createAuth } from './auth/better-auth.js'
import { AuthError } from './auth/common.js'
import { requestContext, type ApiEnv } from './auth/middleware.js'
import { SlidingWindowLimiter } from './auth/rate-limit.js'
import { registerAuthRoutes } from './auth/routes.js'
import type { AuthConfig } from './config.js'
import { registerMcpRoutes } from './mcp/routes.js'

export type ApiApp = Hono<ApiEnv>
export interface ApiDeps {
  db: GlimDb
  config: AuthConfig
  auth: Auth
  limiter: SlidingWindowLimiter
}
export interface CreateAppDeps extends Pick<ApiDeps, 'db' | 'config'>, Partial<Pick<ApiDeps, 'auth' | 'limiter'>> {
  registerRoutes?: (app: ApiApp, deps: ApiDeps) => void
}

const oauthPosts = new Set(['/api/auth/oauth2/token', '/api/auth/oauth2/register', '/api/auth/oauth2/revoke'])
const bearerPosts = new Set(['/api/v1/prompts/compile', '/api/v1/citations'])

function csrfGuard(appOrigin: string): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    const authRoute = c.req.path.startsWith('/api/auth/') || c.req.path.startsWith('/api/v1/auth/')
    c.header('Cache-Control', authRoute ? 'no-store' : 'private, no-store')
    const { headers, method } = c.req.raw
    const origin = headers.get('Origin')
    const site = headers.get('Sec-Fetch-Site')
    if (origin !== null && origin !== appOrigin) throw new AuthError('FORBIDDEN', 403)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (site !== null && site !== 'same-origin') throw new AuthError('FORBIDDEN', 403)
      const cookie = headers.has('Cookie')
      if (cookie && headers.has('Authorization')) throw new AuthError('FORBIDDEN', 403)
      // Only explicitly supported, cookie-free protocol requests may omit Origin.
      const protocol = method === 'POST' && !cookie && (oauthPosts.has(c.req.path) ||
        (bearerPosts.has(c.req.path) && /^Bearer \S+$/i.test(headers.get('Authorization') ?? '')))
      if (origin === null && !protocol) throw new AuthError('FORBIDDEN', 403)
    }
    await next()
  }
}

export function createApp(input: CreateAppDeps): ApiApp {
  const app = new Hono<ApiEnv>()
  const deps: ApiDeps = {
    db: input.db, config: input.config, auth: input.auth ?? createAuth(input.db, input.config),
    limiter: input.limiter ?? new SlidingWindowLimiter(),
  }
  app.use('*', requestContext)
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse()
    const failure = error instanceof AuthError ? error :
      error instanceof ZodError ? new AuthError('VALIDATION_ERROR') : new AuthError('INTERNAL_ERROR', 500)
    if (c.req.path === '/mcp' && [401, 403].includes(failure.status)) {
      c.header('WWW-Authenticate',
        `Bearer resource_metadata="${deps.config.appOrigin}/.well-known/oauth-protected-resource"`)
    }
    return c.json({ code: failure.code, message: failure.message, requestId: c.get('requestId') }, failure.status)
  })
  app.use('/api/*', csrfGuard(deps.config.appOrigin))
  // The standalone MCP transport never authenticates with a browser cookie.
  app.use('/mcp', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    const origin = c.req.header('Origin')
    if ((origin !== undefined && origin !== deps.config.appOrigin) ||
      c.req.header('Sec-Fetch-Site') === 'cross-site') throw new AuthError('FORBIDDEN', 403)
    await next()
  })
  for (const path of ['/api/auth/*', '/api/v1/auth/*', '/api/v1/admin/*', '/api/v1/agent-grants',
    '/api/v1/agent-grants/*', '/mcp']) {
    app.use(path, bodyLimit({ maxSize: 64 * 1024, onError: () => { throw new AuthError('FILE_TOO_LARGE', 413) } }))
  }
  registerAuthRoutes(app, deps)
  registerMcpRoutes(app, deps)
  input.registerRoutes?.(app, deps)
  return app
}
