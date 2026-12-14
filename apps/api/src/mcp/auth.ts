import {
  McpActorContextSchema, McpScopeSchema, type McpActorContext, type WebActorContext,
} from '@glim/contracts'
import {
  agentGrants, domainEvents, oauthAccessTokens, oauthClients, oauthRefreshTokens, users,
  type GlimDb, type GlimTx,
} from '@glim/db'
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { tokenIssuer } from '../auth/better-auth.js'
import {
  AuthError, hashToken, lockActiveUser, lockAndRequireAdmin, projectSpaces, record, requireOwnerOrAdmin,
} from '../auth/common.js'
import type { AuthConfig } from '../config.js'
import { isLoopbackRedirectUri } from './clients.js'

type Origin = Pick<AuthConfig, 'appOrigin'>
type Grant = typeof agentGrants.$inferSelect

export async function revokeGrantsTx(tx: GlimTx, actor: WebActorContext | null,
  target: { grantId: string } | { userId: string }, reason?: string, requestId?: string) {
  const where = 'userId' in target ? eq(agentGrants.userId, target.userId) : eq(agentGrants.id, target.grantId)
  const rows = await tx.update(agentGrants).set({
    revokedAt: sql`now()`, revokedBy: actor?.userId ?? null, revokeReason: reason ?? null,
  }).where(and(where, isNull(agentGrants.revokedAt))).returning({ id: agentGrants.id })
  const ids = rows.map(row => row.id)
  // Disable covers even unbound or previously revoked grant rows.
  for (const table of [oauthAccessTokens, oauthRefreshTokens]) {
    const affected = 'userId' in target ? eq(table.userId, target.userId) : inArray(table.grantId, ids)
    await tx.update(table).set({ revoked: sql`now()` })
      .where(and(affected, isNull(table.revoked)))
  }
  if (!rows.length) return
  await tx.insert(domainEvents).values(ids.map(resourceId => ({ type: 'GRANT_REVOKED' as const, resourceId })))
  for (const id of ids) await record(tx, 'GRANT_REVOKE', actor?.userId ?? null, 'GRANT', id, requestId)
}

export async function revokeAgentGrant(db: GlimDb, actor: WebActorContext, grantId: string,
  reason?: string, requestId?: string) {
  await db.transaction(async tx => {
    // Match the user-before-grant order used by account disable and refresh.
    if (actor.role === 'ADMIN') await lockAndRequireAdmin(tx, actor.userId)
    else await lockActiveUser(tx, actor.userId)
    const [grant] = await tx.select().from(agentGrants).where(eq(agentGrants.id, grantId)).for('update')
    if (!grant) throw new AuthError('NOT_FOUND', 404)
    requireOwnerOrAdmin(actor, grant.userId)
    await revokeGrantsTx(tx, actor, { grantId }, reason, requestId)
  })
}

function exactResource(resources: string[] | null, config: Origin) {
  return resources?.length === 1 && resources[0] === `${config.appOrigin}/mcp`
}

export async function resolveMcpActor(request: Request, db: GlimDb, config: Origin): Promise<McpActorContext> {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!token) throw new AuthError('UNAUTHORIZED', 401)
  const [row] = await db.select({
    access: oauthAccessTokens, grant: agentGrants, user: users,
    activeToken: sql<boolean>`${oauthAccessTokens.expiresAt} > now()`,
    expired: sql<boolean>`${agentGrants.expiresAt} <= now()`,
  }).from(oauthAccessTokens)
    .innerJoin(agentGrants, and(eq(agentGrants.id, oauthAccessTokens.grantId),
      eq(agentGrants.userId, oauthAccessTokens.userId), eq(agentGrants.clientId, oauthAccessTokens.clientId)))
    .innerJoin(users, eq(users.id, agentGrants.userId))
    .innerJoin(oauthClients, and(eq(oauthClients.clientId, agentGrants.clientId), eq(oauthClients.disabled, false)))
    .where(eq(oauthAccessTokens.token, hashToken(token)))
  if (!row || row.access.issuer !== config.appOrigin || !exactResource(row.access.resources, config) ||
    row.access.confirmation != null) throw new AuthError('UNAUTHORIZED', 401)
  const { user, grant, access } = row
  if (user.status !== 'ACTIVE') throw new AuthError('ACCOUNT_DISABLED', 403)
  if (grant.revokedAt || access.revoked) throw new AuthError('GRANT_REVOKED', 403)
  if (row.expired) throw new AuthError('GRANT_EXPIRED', 403)
  if (!row.activeToken) throw new AuthError('UNAUTHORIZED', 401)
  return McpActorContextSchema.parse({
    type: 'mcp', userId: user.id, role: user.role, status: user.status,
    projectSpaceIds: await projectSpaces(db, user.id),
    grantId: grant.id, grantRevoked: false, grantExpiresAt: grant.expiresAt?.toISOString() ?? null,
    scopes: grant.scopes.filter(scope => access.scopes.includes(scope)),
    allowConfidentialRead: grant.allowConfidentialRead,
  })
}

const tokenResponse = z.object({ access_token: z.string(), refresh_token: z.string().optional() })
const invalidGrant = () => Response.json({ error: 'invalid_grant' }, { status: 400 })

async function refreshGrant(tx: GlimTx, form: URLSearchParams, config: Origin, requestId: string) {
  const hash = hashToken(form.get('refresh_token') ?? '')
  const [prior] = await tx.select().from(oauthRefreshTokens).where(eq(oauthRefreshTokens.token, hash))
  if (!prior?.grantId || prior.clientId !== form.get('client_id') || prior.issuer !== config.appOrigin ||
    !exactResource(prior.resources, config)) return
  // All refresh, disable and grant-revoke paths serialize on the grant before
  // touching its tokens. Always re-read rotation state after acquiring the lock.
  await lockActiveUser(tx, prior.userId)
  const [grant] = await tx.select().from(agentGrants).where(and(
    eq(agentGrants.id, prior.grantId), eq(agentGrants.userId, prior.userId),
    eq(agentGrants.clientId, prior.clientId), isNull(agentGrants.revokedAt),
    sql`(${agentGrants.expiresAt} IS NULL OR ${agentGrants.expiresAt} > now())`,
  )).for('update')
  if (!grant) return
  const [current] = await tx.select().from(oauthRefreshTokens).where(and(
    eq(oauthRefreshTokens.id, prior.id), gt(oauthRefreshTokens.expiresAt, sql`now()`),
  )).for('update')
  if (current?.revoked && current.rotatedAt) {
    await revokeGrantsTx(tx, null, { grantId: grant.id }, 'REFRESH_REPLAY', requestId)
  }
  return current && !current.revoked ? grant : undefined
}

async function bindTokens(tx: GlimTx, output: z.infer<typeof tokenResponse>, config: Origin,
  clientId: string, prior: Grant | undefined, requestId: string) {
  const [row] = await tx.select({ access: oauthAccessTokens, client: oauthClients })
    .from(oauthAccessTokens).innerJoin(oauthClients, eq(oauthClients.clientId, oauthAccessTokens.clientId))
    .where(and(eq(oauthAccessTokens.token, hashToken(output.access_token)), isNull(oauthAccessTokens.grantId)))
  if (!row?.access.userId || row.client.disabled || row.access.clientId !== clientId ||
    row.access.confirmation != null || !exactResource(row.access.resources, config)) {
    throw new AuthError('UNAUTHORIZED', 401)
  }
  const { access, client } = row
  const userId = row.access.userId
  const scopes = McpScopeSchema.array().nonempty().parse(access.scopes.filter(s => s !== 'offline_access'))
  let grant: Grant
  if (prior) {
    grant = prior
    if (prior.userId !== userId || prior.clientId !== clientId || scopes.some(s => !prior.scopes.includes(s))) {
      throw new AuthError('UNAUTHORIZED', 401)
    }
  } else {
    const [created] = await tx.insert(agentGrants).values({
      userId, clientId, clientName: client.name ?? clientId, scopes,
    }).returning()
    if (!created) throw new AuthError('INTERNAL_ERROR', 500)
    grant = created
    await record(tx, 'GRANT_CREATE', userId, 'GRANT', created.id, requestId)
  }
  const binding = { grantId: grant.id, issuer: config.appOrigin }
  if (output.refresh_token) {
    const [refresh] = await tx.update(oauthRefreshTokens).set(binding).where(and(
      eq(oauthRefreshTokens.token, hashToken(output.refresh_token)), eq(oauthRefreshTokens.userId, userId),
      eq(oauthRefreshTokens.clientId, clientId), isNull(oauthRefreshTokens.grantId),
    )).returning()
    if (!refresh || access.refreshId !== refresh.id || !exactResource(refresh.resources, config)) {
      throw new AuthError('UNAUTHORIZED', 401)
    }
  } else if (access.refreshId || prior) throw new AuthError('UNAUTHORIZED', 401)
  await tx.update(oauthAccessTokens).set(binding).where(eq(oauthAccessTokens.id, access.id))
}

// Only the provider generates/validates credentials. Nothing leaves this
// transaction until both opaque hashes are bound to the same live grant.
export async function issueAgentGrantToken(db: GlimDb, config: AuthConfig,
  request: Request, requestId: string) {
  const form = new URLSearchParams(await request.text())
  const type = form.get('grant_type')
  const clientId = form.get('client_id')
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded') ||
    !clientId || request.headers.has('dpop') || request.headers.has('authorization') ||
    Array.from(form.keys()).some(k => form.getAll(k).length !== 1) ||
    (type !== 'authorization_code' && type !== 'refresh_token')) {
    return Response.json({ error: 'invalid_request' }, { status: 400 })
  }
  if (form.get('resource') !== `${config.appOrigin}/mcp`) {
    return Response.json({ error: 'invalid_target' }, { status: 400 })
  }
  if (type === 'authorization_code' && (!isLoopbackRedirectUri(form.get('redirect_uri') ?? '') ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(form.get('code_verifier') ?? ''))) return invalidGrant()
  try {
    return await db.transaction(async tx => {
      const grant = type === 'refresh_token' ? await refreshGrant(tx, form, config, requestId) : undefined
      if (type === 'refresh_token' && !grant) return invalidGrant()
      const response = await tokenIssuer(tx, config).handler(new Request(
        `${config.appOrigin}/oauth2/token`, { method: 'POST', body: form },
      ))
      if (!response.ok) {
        if (response.status >= 500) throw new AuthError('INTERNAL_ERROR', 500)
        return response
      }
      const output = tokenResponse.parse(await response.clone().json())
      await bindTokens(tx, output, config, clientId, grant, requestId)
      return response
    })
  } catch (error) {
    if (error instanceof AuthError && error.status < 500) return invalidGrant()
    throw error
  }
}
