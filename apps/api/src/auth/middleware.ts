import { randomUUID } from 'node:crypto'
import { UserDtoSchema, WebActorContextSchema, type WebActorContext } from '@glim/contracts'
import { sessions, users, type GlimDb } from '@glim/db'
import type { Auth } from 'better-auth'
import { and, eq, gt, sql } from 'drizzle-orm'
import type { Context, MiddlewareHandler } from 'hono'
import { AuthError, projectSpaces } from './common.js'

export type ApiEnv = {
  Variables: { requestId: string }
  Bindings: { incoming?: { socket: { remoteAddress?: string | undefined } } }
}

export const requestContext: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const incoming = c.req.header('X-Request-Id')
  const id = incoming && /^[\w.-]{1,128}$/.test(incoming) ? incoming : randomUUID()
  c.set('requestId', id)
  c.header('X-Request-Id', id)
  await next()
}

export function userDto(user: typeof users.$inferSelect) {
  const { id, name, email, role, status, locale, createdAt, updatedAt } = user
  return UserDtoSchema.parse({
    id, name, email, role, status, locale,
    createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(),
  })
}

export async function webIdentity(c: Context, { auth, db }: { auth: Auth; db: GlimDb }) {
  const session = await auth.api.getSession({
    headers: c.req.raw.headers, query: { disableCookieCache: true, disableRefresh: true },
  })
  if (!session) throw new AuthError('UNAUTHORIZED', 401)
  const [row] = await db.select({ user: users }).from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, session.session.id), gt(sessions.expiresAt, sql`now()`)))
  if (!row) throw new AuthError('UNAUTHORIZED', 401)
  if (row.user.status !== 'ACTIVE') throw new AuthError('ACCOUNT_DISABLED', 403)
  const actor = WebActorContextSchema.parse({
    type: 'web', userId: row.user.id, role: row.user.role, status: row.user.status,
    projectSpaceIds: await projectSpaces(db, row.user.id),
  })
  return { actor, user: userDto(row.user), sessionId: session.session.id }
}

export async function resolveWebActor(c: Context, deps: { auth: Auth; db: GlimDb }): Promise<WebActorContext> {
  return (await webIdentity(c, deps)).actor
}
