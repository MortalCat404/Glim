import { isIP } from 'node:net'
import {
  AgentGrantDtoSchema, ConsumePasswordResetRequestSchema, CreateInviteResponseSchema, UserInviteDtoSchema,
} from '@glim/contracts'
import { agentGrants, passwordResets, userInvites, users } from '@glim/db'
import { desc, eq, isNotNull } from 'drizzle-orm'
import type { Context, Handler } from 'hono'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { revokeAgentGrant } from '../mcp/auth.js'
import { AuthError, hashToken, requireAdmin, requireOwnerOrAdmin } from './common.js'
import {
  acceptInvite, consumePasswordReset, createInvite, createPasswordReset, revokeInvite, setUserStatus,
} from './invites.js'
import { resolveWebActor, webIdentity, type ApiEnv } from './middleware.js'
import { credentials, signInTx, signOut } from './sessions.js'

function clientIp(c: Context<ApiEnv>, deps: ApiDeps) {
  const forwarded = c.req.header('X-Real-IP')
  if (deps.config.trustProxy && forwarded && isIP(forwarded)) return forwarded
  return c.env?.incoming?.socket.remoteAddress ?? 'unknown'
}

async function json(c: Context<ApiEnv>) {
  if (c.req.header('content-type')?.split(';')[0]?.trim() !== 'application/json') {
    throw new AuthError('UNSUPPORTED_MEDIA_TYPE', 415)
  }
  return c.req.json<unknown>().catch(() => { throw new AuthError('VALIDATION_ERROR') })
}

function appendCookies(c: Context<ApiEnv>, cookies: string[]) {
  for (const cookie of cookies) c.header('Set-Cookie', cookie, { append: true })
}

export function registerAuthRoutes(app: ApiApp, deps: ApiDeps) {
  const { db, auth, limiter } = deps

  app.get('/api/v1/auth/me', async c => c.json((await webIdentity(c, deps)).user))

  const signIn: Handler<ApiEnv> = async c => {
    const input = credentials.parse(await json(c))
    limiter.check(clientIp(c, deps), input.email)
    const result = await db.transaction(tx => signInTx(tx, auth, input, c.get('requestId')))
    appendCookies(c, result.cookies)
    return c.json(result.user)
  }
  app.post('/api/v1/auth/sign-in', signIn)
  app.post('/api/auth/sign-in/email', signIn)

  const logout: Handler<ApiEnv> = async c => {
    const identity = await webIdentity(c, deps)
    const cookies = await signOut(db, auth, c.req.raw.headers, identity.actor.userId,
      identity.sessionId, c.get('requestId'))
    appendCookies(c, cookies)
    return c.body(null, 204)
  }
  app.post('/api/v1/auth/sign-out', logout)
  app.post('/api/auth/sign-out', logout)

  app.post('/api/v1/auth/accept-invite', async c => {
    const input = await json(c)
    const email = z.object({ email: z.string() }).parse(input).email
    limiter.check(clientIp(c, deps), email)
    const result = await acceptInvite(db, auth, input, c.get('requestId'))
    appendCookies(c, result.cookies)
    return c.json(result.user)
  })
  app.post('/api/v1/auth/reset-password', async c => {
    // Never trust an email supplied alongside a reset token. Unknown tokens
    // share an IP bucket, so changing the guess cannot reset the counter.
    const input = ConsumePasswordResetRequestSchema.parse(await json(c))
    const [target] = await db.select({ email: users.email }).from(passwordResets)
      .innerJoin(users, eq(users.id, passwordResets.userId))
      .where(eq(passwordResets.tokenHash, hashToken(input.token)))
    limiter.check(clientIp(c, deps), target?.email)
    await consumePasswordReset(db, auth, input, c.get('requestId'))
    return c.body(null, 204)
  })

  app.post('/api/v1/admin/invites', async c => {
    const actor = await resolveWebActor(c, deps)
    const { id, ...result } = await createInvite(db, actor, await json(c), c.get('requestId'))
    c.header('Location', `/api/v1/admin/invites/${id}`)
    return c.json(CreateInviteResponseSchema.parse(result), 201)
  })
  app.get('/api/v1/admin/invites', async c => {
    requireAdmin(await resolveWebActor(c, deps))
    // The public list DTO requires a creator. System bootstrap links are never listed.
    const rows = await db.select({
      id: userInvites.id, role: userInvites.role, name: userInvites.invitedName, email: userInvites.invitedEmail,
      createdBy: userInvites.createdBy, createdAt: userInvites.createdAt, expiresAt: userInvites.expiresAt,
      usedAt: userInvites.usedAt, revokedAt: userInvites.revokedAt, acceptedUserId: userInvites.acceptedUserId,
    }).from(userInvites).where(isNotNull(userInvites.createdBy)).orderBy(desc(userInvites.createdAt))
    return c.json(rows.map(row => UserInviteDtoSchema.parse({
      ...row, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString(),
      usedAt: row.usedAt?.toISOString() ?? null, revokedAt: row.revokedAt?.toISOString() ?? null,
    })))
  })
  app.post('/api/v1/admin/invites/:id/revoke', async c => {
    await revokeInvite(db, await resolveWebActor(c, deps), z.uuid().parse(c.req.param('id')), c.get('requestId'))
    return c.body(null, 204)
  })
  app.post('/api/v1/admin/users/:id/password-reset', async c => {
    const actor = await resolveWebActor(c, deps)
    return c.json(await createPasswordReset(db, actor, c.req.param('id'), c.get('requestId')), 201)
  })
  for (const [action, status] of [['disable', 'DISABLED'], ['enable', 'ACTIVE']] as const) {
    app.post(`/api/v1/admin/users/:id/${action}`, async c => {
      await setUserStatus(db, await resolveWebActor(c, deps), c.req.param('id'), status, c.get('requestId'))
      return c.body(null, 204)
    })
  }

  app.get('/api/v1/agent-grants', async c => {
    const actor = await resolveWebActor(c, deps)
    const userId = c.req.query('userId') ?? actor.userId
    requireOwnerOrAdmin(actor, userId)
    const rows = await db.select().from(agentGrants).where(eq(agentGrants.userId, userId))
      .orderBy(desc(agentGrants.createdAt))
    return c.json(rows.map(({ revokedBy, revokeReason, ...row }) => AgentGrantDtoSchema.parse({
      ...row, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt?.toISOString() ?? null,
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null, revokedAt: row.revokedAt?.toISOString() ?? null,
    })))
  })
  app.post('/api/v1/agent-grants/:id/revoke', async c => {
    await revokeAgentGrant(db, await resolveWebActor(c, deps), z.uuid().parse(c.req.param('id')),
      undefined, c.get('requestId'))
    return c.body(null, 204)
  })
}
