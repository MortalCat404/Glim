import { randomUUID } from 'node:crypto'
import {
  AcceptInviteRequestSchema, ConsumePasswordResetRequestSchema, CreateInviteRequestSchema,
  INVITE_DEFAULT_TTL_HOURS, PASSWORD_RESET_DEFAULT_TTL_MINUTES, UserStatusSchema,
  type UserStatus, type WebActorContext,
} from '@glim/contracts'
import {
  accounts, domainEvents, passwordResets, sessions, userInvites, users,
  type GlimDb, type GlimTx,
} from '@glim/db'
import type { Auth } from 'better-auth'
import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { revokeGrantsTx } from '../mcp/auth.js'
import {
  AuthError, hashToken, lockActiveUser, lockAndRequireAdmin, newToken, normalizeEmail, record, requireAdmin,
  requireRemainingAdmin,
} from './common.js'
import { signInTx } from './sessions.js'

const now = sql`now()`

async function guardBootstrap(tx: GlimTx, requestId?: string) {
  // A replacement link invalidates an earlier, unclaimed cold-start link.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('glim.bootstrap.admin'))`)
  const replaced = await tx.update(userInvites).set({ revokedAt: now }).where(and(
    isNull(userInvites.createdBy), eq(userInvites.role, 'ADMIN'), isNull(userInvites.usedAt),
    isNull(userInvites.revokedAt), gt(userInvites.expiresAt, now),
  )).returning({ id: userInvites.id })
  const [existing] = await tx.select({ id: users.id }).from(users)
    .where(and(eq(users.role, 'ADMIN'), eq(users.status, 'ACTIVE'))).limit(1)
  if (existing) throw new AuthError('CONFLICT', 409)
  for (const row of replaced) await record(tx, 'INVITE_REVOKE', null, 'INVITE', row.id, requestId)
}

export async function createInvite(db: GlimDb, actor: WebActorContext | null, input: unknown, requestId?: string) {
  const data = CreateInviteRequestSchema.parse(input)
  if (actor) requireAdmin(actor)
  else if (data.role !== 'ADMIN' || !data.email) throw new AuthError('FORBIDDEN', 403)
  const token = newToken()
  return db.transaction(async tx => {
    if (actor) await lockAndRequireAdmin(tx, actor.userId)
    else await guardBootstrap(tx, requestId)
    const [row] = await tx.insert(userInvites).values({
      tokenHash: hashToken(token), createdBy: actor?.userId ?? null, role: data.role,
      invitedEmail: data.email ? normalizeEmail(data.email) : null, invitedName: data.name ?? null,
      expiresAt: actor ? sql`now() + ${INVITE_DEFAULT_TTL_HOURS} * interval '1 hour'` :
        sql`now() + interval '30 minutes'`,
    }).returning()
    if (!row) throw new AuthError('INTERNAL_ERROR', 500)
    await record(tx, 'INVITE_CREATE', actor?.userId ?? null, 'INVITE', row.id, requestId)
    return { id: row.id, invitePath: '/invite/' + token, expiresAt: row.expiresAt.toISOString() }
  })
}

export async function revokeInvite(db: GlimDb, actor: WebActorContext, id: string, requestId?: string) {
  requireAdmin(actor)
  await db.transaction(async tx => {
    await lockAndRequireAdmin(tx, actor.userId)
    const [row] = await tx.update(userInvites).set({ revokedAt: now, revokedBy: actor.userId })
      .where(and(eq(userInvites.id, id), isNull(userInvites.usedAt), isNull(userInvites.revokedAt)))
      .returning({ id: userInvites.id })
    if (!row) throw new AuthError('INVITE_INVALID')
    await record(tx, 'INVITE_REVOKE', actor.userId, 'INVITE', id, requestId)
  })
}

async function passwordHash(auth: Auth, password: string) {
  const ctx = await auth.$context
  if (password.length > ctx.password.config.maxPasswordLength) throw new AuthError('VALIDATION_ERROR')
  return ctx.password.hash(password)
}

export async function acceptInvite(db: GlimDb, auth: Auth, input: unknown, requestId?: string) {
  const data = AcceptInviteRequestSchema.parse(input)
  const email = normalizeEmail(data.email)
  const tokenHash = hashToken(data.token)
  return db.transaction(async tx => {
    const [invite] = await tx.update(userInvites).set({ usedAt: now }).where(and(
      eq(userInvites.tokenHash, tokenHash), isNull(userInvites.usedAt),
      isNull(userInvites.revokedAt), gt(userInvites.expiresAt, now),
    )).returning()
    if (!invite) {
      const [row] = await tx.select().from(userInvites).where(eq(userInvites.tokenHash, tokenHash))
      if (!row) throw new AuthError('INVITE_INVALID')
      if (row.usedAt) throw new AuthError('INVITE_ALREADY_USED', 409)
      if (row.revokedAt) throw new AuthError('INVITE_REVOKED')
      throw new AuthError('INVITE_EXPIRED')
    }
    if (invite.invitedEmail && normalizeEmail(invite.invitedEmail) !== email) throw new AuthError('INVITE_INVALID')
    const id = randomUUID()
    const [user] = await tx.insert(users).values({
      id, email, name: data.name, role: invite.role, status: 'ACTIVE',
    }).onConflictDoNothing({ target: users.email }).returning({ id: users.id })
    if (!user) throw new AuthError('CONFLICT', 409)
    await tx.insert(accounts).values({
      id: randomUUID(), userId: id, accountId: id, providerId: 'credential',
      password: await passwordHash(auth, data.password),
    })
    await tx.update(userInvites).set({ acceptedUserId: id }).where(eq(userInvites.id, invite.id))
    await record(tx, 'INVITE_ACCEPT', id, 'INVITE', invite.id, requestId)
    return signInTx(tx, auth, { email, password: data.password }, requestId)
  })
}

export async function createPasswordReset(db: GlimDb, actor: WebActorContext, userId: string, requestId?: string) {
  requireAdmin(actor)
  const token = newToken()
  return db.transaction(async tx => {
    const target = (await lockAndRequireAdmin(tx, actor.userId, [userId])).get(userId)
    if (!target) throw new AuthError('NOT_FOUND', 404)
    if (target.status !== 'ACTIVE') throw new AuthError('ACCOUNT_DISABLED', 403)
    const [row] = await tx.insert(passwordResets).values({
      userId, createdBy: actor.userId, tokenHash: hashToken(token),
      expiresAt: sql`now() + ${PASSWORD_RESET_DEFAULT_TTL_MINUTES} * interval '1 minute'`,
    }).returning()
    if (!row) throw new AuthError('INTERNAL_ERROR', 500)
    await record(tx, 'PASSWORD_RESET_CREATE', actor.userId, 'PASSWORD_RESET', row.id, requestId)
    return { resetPath: '/reset-password/' + token, expiresAt: row.expiresAt.toISOString() }
  })
}

export async function consumePasswordReset(db: GlimDb, auth: Auth, input: unknown, requestId?: string) {
  const data = ConsumePasswordResetRequestSchema.parse(input)
  const tokenHash = hashToken(data.token)
  await db.transaction(async tx => {
    const [reset] = await tx.update(passwordResets).set({ usedAt: now }).where(and(
      eq(passwordResets.tokenHash, tokenHash), isNull(passwordResets.usedAt),
      isNull(passwordResets.revokedAt), gt(passwordResets.expiresAt, now),
    )).returning()
    if (!reset) {
      const [row] = await tx.select().from(passwordResets).where(eq(passwordResets.tokenHash, tokenHash))
      if (!row || row.revokedAt) throw new AuthError('PASSWORD_RESET_INVALID')
      throw new AuthError(row.usedAt ? 'PASSWORD_RESET_USED' : 'PASSWORD_RESET_EXPIRED')
    }
    await lockActiveUser(tx, reset.userId)
    const [account] = await tx.update(accounts)
      .set({ password: await passwordHash(auth, data.password), updatedAt: now })
      .where(and(eq(accounts.userId, reset.userId), eq(accounts.providerId, 'credential'),
        eq(accounts.accountId, reset.userId))).returning({ id: accounts.id })
    if (!account) throw new AuthError('PASSWORD_RESET_INVALID')
    await tx.delete(sessions).where(eq(sessions.userId, reset.userId))
    await tx.insert(domainEvents).values({ type: 'SESSION_REVOKED' })
    await record(tx, 'PASSWORD_RESET_CONSUME', reset.userId, 'PASSWORD_RESET', reset.id, requestId)
  })
}

export async function setUserStatus(db: GlimDb, actor: WebActorContext, userId: string,
  status: UserStatus, requestId?: string) {
  requireAdmin(actor)
  UserStatusSchema.parse(status)
  await db.transaction(async tx => {
    const locked = await lockAndRequireAdmin(tx, actor.userId, [userId], status === 'DISABLED')
    const target = locked.get(userId)
    if (!target) throw new AuthError('NOT_FOUND', 404)
    if (status === 'DISABLED') requireRemainingAdmin(locked, target)
    await tx.update(users).set({
      status, disabledAt: status === 'DISABLED' ? now : null, updatedAt: now,
    }).where(eq(users.id, userId))
    // Wave 0 allows opaque text user IDs, while event resource IDs must be UUIDs.
    const resourceId = z.uuid().safeParse(userId).data ?? null
    await tx.insert(domainEvents).values({ type: 'USER_CHANGED', resourceId })
    if (status === 'DISABLED') {
      await tx.delete(sessions).where(eq(sessions.userId, userId))
      await tx.insert(domainEvents).values({ type: 'SESSION_REVOKED' })
      await revokeGrantsTx(tx, actor, { userId }, 'ACCOUNT_DISABLED', requestId)
    }
    await record(tx, 'USER_STATUS_CHANGE', actor.userId, 'USER', userId, requestId)
  })
}
