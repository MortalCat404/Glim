import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { AuditAction, AuditEventInput, ErrorCode, WebActorContext } from '@glim/contracts'
import { auditService } from '@glim/core/audit'
import { policyService } from '@glim/core/policy'
import { spaceMembers, users, type GlimDbOrTx, type GlimTx } from '@glim/db'
import { eq } from 'drizzle-orm'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const normalizeEmail = (email: string) => email.trim().toLowerCase()

export class AuthError extends Error {
  constructor(readonly code: ErrorCode, readonly status: ContentfulStatusCode = 400) {
    super(code)
  }
}

export function requireAdmin(actor: WebActorContext) {
  if (!policyService.canManageAdmin(actor)) throw new AuthError('INSUFFICIENT_ROLE', 403)
}

export function requireOwnerOrAdmin(actor: WebActorContext, userId: string) {
  if (actor.status !== 'ACTIVE' || (actor.userId !== userId && !policyService.canManageAdmin(actor))) {
    throw new AuthError('FORBIDDEN', 403)
  }
}

export async function lockActiveUser(tx: GlimTx, userId: string) {
  const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('no key update')
  if (!user) throw new AuthError('NOT_FOUND', 404)
  if (user.status !== 'ACTIVE') throw new AuthError('ACCOUNT_DISABLED', 403)
  return user
}

export async function projectSpaces(db: GlimDbOrTx, userId: string) {
  const rows = await db.select({ id: spaceMembers.spaceId }).from(spaceMembers)
    .where(eq(spaceMembers.userId, userId))
  return rows.map(row => row.id)
}

export function record(tx: GlimTx, action: AuditAction, actorUserId: string | null,
  resourceType: NonNullable<AuditEventInput['resourceType']>, resourceId: string, requestId?: string) {
  return auditService.record(tx, {
    action, actorUserId, actorType: actorUserId ? 'web' : 'system', outcome: 'SUCCESS',
    resourceType, resourceId, requestId: requestId ?? randomUUID(),
    ...(resourceType === 'GRANT' ? { grantId: resourceId } : {}),
  })
}
