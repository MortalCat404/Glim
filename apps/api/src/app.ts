import type { GlimDb } from '@glim/db'
import type { Auth } from 'better-auth'
import { Hono } from 'hono'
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
  for (const path of ['/api/auth/*', '/api/v1/auth/*', '/api/v1/admin/*', '/api/v1/agent-grants',
    '/api/v1/agent-grants/*', '/mcp']) {
    app.use(path, async (c, next) => {
      c.header('Cache-Control', 'no-store')
      const origin = c.req.header('Origin')
      if (origin && origin !== deps.config.appOrigin) throw new AuthError('FORBIDDEN', 403)
      await next()
    }, bodyLimit({ maxSize: 64 * 1024, onError: () => { throw new AuthError('FILE_TOO_LARGE', 413) } }))
  }
  registerAuthRoutes(app, deps)
  registerMcpRoutes(app, deps)
  input.registerRoutes?.(app, deps)
  return app
}
