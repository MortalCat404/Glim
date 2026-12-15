import { McpScopeSchema, McpToolNameSchema, type McpActorContext } from '@glim/contracts'
import { auditService } from '@glim/core/audit'
import { oauthClients } from '@glim/db'
import { Server, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server'
import { eq } from 'drizzle-orm'
import type { ApiApp, ApiDeps } from '../app.js'
import { AuthError } from '../auth/common.js'
import { resolveWebActor } from '../auth/middleware.js'
import { invokeTool, tools, type McpDeps } from './tools/index.js'
import { issueAgentGrantToken, resolveMcpActor } from './auth.js'
import { isLoopbackRedirectUri, oauthScopes, registeredClientSchema } from './clients.js'

export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/mcp`, authorization_servers: [origin],
    scopes_supported: McpScopeSchema.options, bearer_methods_supported: ['header'],
  }
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin, authorization_endpoint: `${origin}/api/auth/oauth2/authorize`,
    token_endpoint: `${origin}/api/auth/oauth2/token`,
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'],
    scopes_supported: oauthScopes, authorization_response_iss_parameter_supported: true,
  }
}

export async function handleMcp(request: Request, actor: McpActorContext, deps?: McpDeps) {
  // Stateless transport, fresh actor per HTTP request, no persisted MCP sessions.
  const server = new Server({ name: 'glim', version: '0.1.0' }, { capabilities: { tools: {} } })
  // Without service dependencies only protocol probes are available.
  server.setRequestHandler('tools/list', () => ({ tools: deps ? tools : [] }))
  server.setRequestHandler('tools/call', ({ params }) => invokeTool(actor, params, deps))
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  await server.connect(transport)
  try {
    return await transport.handleRequest(request)
  } finally {
    await server.close()
  }
}

export function registerMcpRoutes(app: ApiApp, deps: ApiDeps) {
  const { db, config, auth } = deps
  const origin = config.appOrigin
  for (const suffix of ['', '/mcp']) {
    app.get(`/.well-known/oauth-protected-resource${suffix}`, c => c.json(protectedResourceMetadata(origin)))
  }
  app.get('/.well-known/oauth-authorization-server', c => c.json(authorizationServerMetadata(origin)))

  // Authenticated metadata lookup for the /oauth/consent SPA screen.
  app.get('/api/v1/oauth/clients/:clientId', async c => {
    await resolveWebActor(c, deps)
    const parsed = registeredClientSchema.shape.clientId.safeParse(c.req.param('clientId'))
    if (!parsed.success) throw new AuthError('NOT_FOUND', 404)
    const [row] = await db.select({ clientId: oauthClients.clientId, name: oauthClients.name })
      .from(oauthClients).where(eq(oauthClients.clientId, parsed.data))
    if (!row) throw new AuthError('NOT_FOUND', 404)
    return c.json({ clientId: row.clientId, name: row.name })
  })

  app.all('/mcp', async c => {
    const actor = await resolveMcpActor(c.req.raw, db, config).catch(async error => {
      // Tool clients must reauthorize a revoked bearer. Preserve the existing
      // GRANT_REVOKED response for non-tool protocol requests.
      if (error instanceof AuthError && ['GRANT_REVOKED', 'ACCOUNT_DISABLED', 'GRANT_EXPIRED'].includes(error.code)
        && c.req.method === 'POST') {
        const body = await c.req.json<{ method?: unknown; params?: { name?: unknown } }>().catch(() => null)
        if (body?.method === 'tools/call') {
          const tool = McpToolNameSchema.safeParse(body.params?.name)
          await auditService.record(db, {
            action: 'MCP_TOOL_CALL', outcome: 'DENIED', actorType: 'mcp', requestId: c.get('requestId'),
            errorCode: error.code, ...(tool.success && { tool: tool.data }),
          })
          throw new AuthError(error.code, 401)
        }
      }
      throw error
    })
    if (c.req.method !== 'POST') return c.body(null, 405, { Allow: 'POST' })
    return handleMcp(c.req.raw, actor, { db, config, requestId: c.get('requestId') })
  })

  // Dispatch only exact endpoints. Generic account mutation, DCR and alternate
  // token issuance endpoints must never bypass the Glim transaction boundary.
  app.all('/api/auth/*', async c => {
    const request = c.req.raw
    const url = new URL(request.url)
    const path = url.pathname.slice('/api/auth'.length)
    const method = request.method
    if (path === '/sign-up/email') throw new AuthError('SIGNUP_DISABLED', 403)
    if (path === '/oauth2/token' && method === 'POST') {
      return issueAgentGrantToken(db, config, request, c.get('requestId'))
    }
    if (path === '/oauth2/authorize' && method === 'GET') {
      const query = url.searchParams
      if (query.get('resource') !== `${origin}/mcp`) return c.json({ error: 'invalid_target' }, 400)
      if (Array.from(query.keys()).some(key => query.getAll(key).length !== 1) ||
        query.get('response_type') !== 'code' || query.get('code_challenge_method') !== 'S256' ||
        !/^[A-Za-z0-9_-]{43}$/.test(query.get('code_challenge') ?? '') ||
        !isLoopbackRedirectUri(query.get('redirect_uri') ?? '') ||
        !query.get('scope')?.split(' ').some(s => McpScopeSchema.safeParse(s).success)) {
        return c.json({ error: 'invalid_request' }, 400)
      }
      // A previous consent must not allow silent re-authorization after revocation.
      if (query.get('prompt') === 'none') return c.json({ error: 'consent_required' }, 400)
      query.set('prompt', 'consent')
      try {
        await resolveWebActor(c, deps)
      } catch (error) {
        if (!(error instanceof AuthError && error.code === 'UNAUTHORIZED')) throw error
        // Let the provider sign the continuation query and redirect to login.
      }
    } else if (method === 'POST' && (path === '/oauth2/consent' || path === '/oauth2/continue')) {
      await resolveWebActor(c, deps)
    } else if (method !== 'GET' || path !== '/ok') {
      throw new AuthError('NOT_FOUND', 404)
    }
    return auth.handler(new Request(origin + path + url.search, request))
  })
}
