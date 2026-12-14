import {
  AuditEventInputSchema, AuditLogDtoSchema, type AuditEventInput, type AuditLogDto,
} from '@glim/contracts'
import { auditLogs, type GlimDbOrTx } from '@glim/db'
import { redactAuditDetails, redactSensitiveString } from './redact.js'
import type { SafeAuditEventInput } from './types.js'

export class AuditService {
  formatLogEntry<D extends Record<string, unknown> = Record<string, never>>(
    input: SafeAuditEventInput<D>,
  ): AuditEventInput {
    const { details, requestId, resourceId, actorUserId, ...fields } = input
    return AuditEventInputSchema.parse({
      ...fields,
      requestId: redactSensitiveString(requestId),
      actorUserId: actorUserId == null ? actorUserId : redactSensitiveString(actorUserId),
      resourceId: resourceId === undefined ? undefined : redactSensitiveString(resourceId),
      details: redactAuditDetails(details),
    })
  }

  async record<D extends Record<string, unknown> = Record<string, never>>(
    db: GlimDbOrTx,
    input: SafeAuditEventInput<D>,
  ): Promise<AuditLogDto> {
    // Use the caller's transaction so the event and the business change commit together.
    const event = this.formatLogEntry<D>(input)
    const [row] = await db.insert(auditLogs).values(event).returning()
    if (!row) throw new Error('Audit log insert returned no row')
    return AuditLogDtoSchema.parse({
      ...row,
      createdAt: row.createdAt.toISOString(),
      tool: row.tool ?? undefined,
      resourceType: row.resourceType ?? undefined,
      resourceId: row.resourceId ?? undefined,
      errorCode: row.errorCode ?? undefined,
      details: row.details ?? undefined,
    })
  }
}

export const auditService = new AuditService()
