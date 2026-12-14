import { domainEvents, sessions, users, type GlimDb, type GlimTx } from '@glim/db'
import type { Auth } from 'better-auth'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { authInTransaction } from './better-auth.js'
import { AuthError, normalizeEmail, record } from './common.js'
import { userDto } from './middleware.js'

export const credentials = z.strictObject({ email: z.email(), password: z.string().min(1) })

export async function signInTx(tx: GlimTx, auth: Auth, input: z.infer<typeof credentials>, requestId?: string) {
  const email = normalizeEmail(input.email)
  // Serialize credential verification + session creation with resets and disable.
  const [user] = await tx.select().from(users).where(eq(users.email, email)).for('update')
  const result = await authInTransaction(auth, tx).api.signInEmail({
    body: { email, password: input.password }, asResponse: true,
  })
  if (result.status >= 500) throw new AuthError('INTERNAL_ERROR', 500)
  if (!result.ok || !user) throw new AuthError('INVALID_CREDENTIALS', 401)
  if (user.status !== 'ACTIVE') throw new AuthError('ACCOUNT_DISABLED', 403)
  const cookies = result.headers.getSetCookie()
  if (!cookies.length) throw new AuthError('INTERNAL_ERROR', 500)
  await record(tx, 'SIGN_IN', user.id, 'USER', user.id, requestId)
  return { user: userDto(user), cookies }
}

export async function signOut(db: GlimDb, auth: Auth, headers: Headers,
  userId: string, sessionId: string, requestId: string) {
  return db.transaction(async tx => {
    const result = await authInTransaction(auth, tx).api.signOut({ headers, asResponse: true })
    if (!result.ok) throw new AuthError('INTERNAL_ERROR', 500)
    // Better Auth treats adapter failures at logout as best-effort. Fail closed.
    await tx.delete(sessions).where(eq(sessions.id, sessionId))
    await tx.insert(domainEvents).values({ type: 'SESSION_REVOKED' })
    await record(tx, 'SIGN_OUT', userId, 'USER', userId, requestId)
    return result.headers.getSetCookie()
  })
}
