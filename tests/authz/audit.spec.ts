import { randomUUID } from 'node:crypto'
import { AuditEventInputSchema, AuditLogDtoSchema, type AuditEventInput } from '@glim/contracts'
import {
  AuditService, redactAuditDetails, redactSensitiveString, type SafeAuditDetails, type SafeAuditEventInput,
} from '@glim/core/audit'
import { auditLogs, createDb, users, type GlimDbOrTx } from '@glim/db'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, expectTypeOf, it } from 'vitest'

const audit = new AuditService()
const event = {
  requestId: randomUUID(), action: 'ASSET_READ', outcome: 'SUCCESS',
  actorType: 'web', resourceType: 'ASSET', resourceId: 'A-101',
} as const satisfies AuditEventInput

const forbidden = [
  'token', 'tokenHash', 'token_hash', 'password', 'passwordHash', 'password_hash', 'passwd', 'pwd',
  'secret', 'clientSecret', 'client_secret', 'encryptedSecret', 'encrypted_secret', 'apiKey', 'api_key',
  'authorization', 'Authorization', 'cookie', 'Cookie', 'setCookie', 'set-cookie',
  'accessToken', 'access_token', 'refreshToken', 'refresh_token', 'privateKey', 'private_key',
  'encryptionKey', 'encryption_key', 'credential', 'credentials', 'bearer', 'sessionId', 'session_id',
  'invitePath', 'invite_path', 'inviteUrl', 'invite_url', 'resetPath', 'reset_path', 'resetUrl', 'reset_url',
  'API_KEY', 'SessionId', 'CLIENT-SECRET', 'Set-Cookie', 'inviteLink', 'RESET_LINK', 'signature',
] as const

// Never executed. The core typecheck includes this file, so a weakened input
// type makes the corresponding @ts-expect-error directive a compiler error.
function checkAuditInputs(db: GlimDbOrTx) {
  type Key = typeof forbidden[number]
  expectTypeOf<SafeAuditDetails<Record<Key, string>>[Key]>().toBeNever()
  expectTypeOf<SafeAuditEventInput<{ count: number }>>().toExtend<AuditEventInput>()
  const safe = { ...event, details: { items: [{ code: 'A-101', tag: null }], count: 1 } }
  void audit.record(db, safe)
  audit.formatLogEntry(safe)
  const parsed: AuditEventInput = AuditEventInputSchema.parse(safe)
  void audit.record(db, parsed)
  audit.formatLogEntry(parsed)
  // @ts-expect-error password fields cannot be persisted
  void audit.record(db, { ...event, details: { password: 'x' } })
  // @ts-expect-error token fields cannot be persisted
  void audit.record(db, { ...event, details: { token: 'x' } })
  // @ts-expect-error API keys cannot be persisted
  void audit.record(db, { ...event, details: { apiKey: 'x' } })
  // @ts-expect-error nested secrets cannot be persisted
  void audit.record(db, { ...event, details: { nested: { secret: 'x' } } })
  // @ts-expect-error headers cannot be persisted
  void audit.record(db, { ...event, details: { Authorization: 'Bearer x' } })
  // @ts-expect-error invite paths cannot be persisted
  void audit.record(db, { ...event, details: { invitePath: '/invite/x' } })
  // @ts-expect-error token hashes cannot be persisted
  void audit.record(db, { ...event, details: { token_hash: 'abc' } })
  // @ts-expect-error password fields cannot be logged
  audit.formatLogEntry({ ...event, details: { password: 'x' } })
  // @ts-expect-error token fields cannot be logged
  audit.formatLogEntry({ ...event, details: { token: 'x' } })
  // @ts-expect-error API keys cannot be logged
  audit.formatLogEntry({ ...event, details: { apiKey: 'x' } })
  // @ts-expect-error nested secrets cannot be logged
  audit.formatLogEntry({ ...event, details: { nested: { secret: 'x' } } })
  // @ts-expect-error headers cannot be logged
  audit.formatLogEntry({ ...event, details: { Authorization: 'Bearer x' } })
  // @ts-expect-error invite paths cannot be logged
  audit.formatLogEntry({ ...event, details: { invitePath: '/invite/x' } })
  // @ts-expect-error token hashes cannot be logged
  audit.formatLogEntry({ ...event, details: { token_hash: 'abc' } })
  const unsafe = { items: [{ nested: { 'CLIENT-SECRET': 'x' } }] }
  // @ts-expect-error arrays and predeclared variables cannot bypass the guard
  audit.formatLogEntry({ ...event, details: unsafe })
  // @ts-expect-error mixed capitalization and separators
  void audit.record(db, { ...event, details: { group: [{ 'Set-Cookie': 'x' }] } })
}
void checkAuditInputs

// Synthetic markers, deliberately assembled so no real keys enter the fixtures.
const marker = 'SENSITIVE1234567'
const prefixes = ['sk-', 'pk-', 'ghp_', 'gho_', 'glpat-', 'xoxb-', 'xoxa-', 'xoxp-', 'xoxr-', 'xoxs-', 'AKIA', 'LTAI']
const protocols = ['http', 'https', 'postgres', 'postgresql', 'redis', 'amqp', 'mysql']
const params = ['token', 'access_token', 'refresh_token', 'api_key', 'apikey', 'key', 'secret', 'password', 'sig', 'signature', 'code']
const safeFields = {
  id: randomUUID(), code: 'A-101', technique: 'T-01', role: 'CURATOR', count: 42,
  text: '拾灵 · Light and motion', nested: [true, false, null, 3.5],
}

function unsafeDetails() {
  const shared = { password: marker, code: 'A-101' }
  const details: Record<string, unknown> = {
    safe: safeFields,
    fields: Object.fromEntries(forbidden.map(key => [key, marker])),
    nested: [shared, { inner: [shared, { signingSignature: marker, authHeader: marker }] }],
    values: [
      `Bearer ${marker}`, `Basic ${marker}==`, `eyJheader.eyJpayload.${marker}`,
      `/invite/${marker}`, `/reset-password/${marker}`,
      `https://example.invalid/?token=${marker}&api_key=${marker}`,
      ...prefixes.map(prefix => prefix + marker),
      ...protocols.map(protocol => `${protocol}://fixture:${marker}@host/db`),
    ],
  }
  details.cycle = [details]
  return details
}

describe('runtime audit redaction', () => {
  it('masks headers, JWTs, one-time paths, every provider key, URL scheme and query parameter', () => {
    expect(redactSensitiveString('Bearer abc, Basic Zm9vOg==')).toBe('Bearer [REDACTED], Basic [REDACTED]')
    expect(redactSensitiveString('data eyJabc.eyJdef.h-i_j')).toBe('data [REDACTED_JWT]')
    expect(redactSensitiveString('https://host/invite/a_B-1 /reset-password/Z-2_c'))
      .toBe('https://host/invite/[REDACTED] /reset-password/[REDACTED]')
    for (const prefix of prefixes) {
      expect(redactSensitiveString(prefix + marker), prefix).toBe('[REDACTED_KEY]')
    }
    for (const protocol of protocols) {
      expect(redactSensitiveString(`${protocol}://user:${marker}@host/db`)).toBe(`${protocol}://[REDACTED]@host/db`)
    }
    const query = (value: string) => '?' + params.map(key => `${key}=${value}`).join('&') + '&page=2#section'
    expect(redactSensitiveString(query(marker))).toBe(query('[REDACTED]'))
  })

  it('sanitizes unknown nested values, repeated objects, cycles and opaque IDs without mutation', () => {
    const input = unsafeDetails()
    const entry = audit.formatLogEntry({
      ...event, actorType: 'mcp', grantId: randomUUID(), actorUserId: 'opaque-id',
      action: 'MCP_TOOL_CALL', outcome: 'DENIED', tool: 'get_asset', errorCode: 'FORBIDDEN',
      requestId: `/reset-password/${marker}`,
      resourceId: `postgresql://user:${marker}@host/invite/${marker}?code=${marker}`,
      details: input as any,
    })
    expect(AuditEventInputSchema.parse(entry)).toEqual(entry)
    expect(JSON.stringify(entry)).not.toContain(marker)
    expect(entry).toMatchObject({
      requestId: '/reset-password/[REDACTED]',
      resourceId: 'postgresql://[REDACTED]@host/invite/[REDACTED]?code=[REDACTED]',
      details: {
        safe: safeFields, cycle: ['[REDACTED]'],
        fields: Object.fromEntries(forbidden.map(key => [key, '[REDACTED]'])),
        nested: [
          { code: 'A-101', password: '[REDACTED]' },
          { inner: [{ code: 'A-101', password: '[REDACTED]' },
            { signingSignature: '[REDACTED]', authHeader: '[REDACTED]' }] },
        ],
      },
    })
    expect(input.fields).toMatchObject({ token: marker })
    expect(input.nested).toMatchObject([{ password: marker }, { inner: expect.any(Array) }])
    expect(input.cycle).toEqual([input])
    expect(entry.details?.safe).not.toBe(safeFields)
  })

  it('bounds traversal, drops non-record roots and never invokes input toJSON hooks', () => {
    let deep: unknown = marker
    for (let depth = 0; depth < 100; depth++) deep = { deeper: [deep] }
    const output = redactAuditDetails({ deep, custom: { toJSON: () => marker }, invalid: 1n })
    expect(JSON.stringify(output)).not.toContain(marker)
    expect(JSON.stringify(output)).toContain('[REDACTED]')
    for (const root of [null, [], 'raw', undefined, 123]) expect(redactAuditDetails(root)).toBeUndefined()
  })

  it('validates and sanitizes before insertion and maps nullable columns to an audited DTO', async () => {
    const inserted: AuditEventInput[] = []
    const db = {
      insert(table: unknown) {
        expect(table).toBe(auditLogs)
        return {
          values(event: AuditEventInput) {
            inserted.push(event)
            return { returning: async () => [{
              ...event, id: randomUUID(), createdAt: new Date(), actorUserId: null, grantId: null,
              errorCode: null, tool: null, resourceType: null, resourceId: null, details: event.details ?? null,
            }] }
          },
        }
      },
    } as unknown as GlimDbOrTx
    await expect(audit.record(db, { ...event, requestId: ' ' })).rejects.toThrow()
    expect(inserted).toHaveLength(0)
    const result = await audit.record(db, { ...event, details: unsafeDetails() as any })
    expect(AuditLogDtoSchema.parse(result)).toEqual(result)
    expect(result.details?.safe).toEqual(safeFields)
    expect(JSON.stringify(inserted)).not.toContain(marker)
    expect(inserted).toHaveLength(1)
    expect((await audit.record(db, event)).details).toBeUndefined()
  })
})

it.skipIf(process.env.DATABASE_URL === undefined)(
  'persists only redacted JSONB in PostgreSQL and rolls back both audit and business rows',
  async () => {
    const db = createDb()
    const rollback = new Error('rollback audit fixtures')
    const userId = randomUUID()
    const requestId = randomUUID()
    try {
      await db.transaction(async tx => {
        await tx.insert(users).values({ id: userId, name: 'Audit fixture', email: `${userId}@example.invalid` })
        const log = await audit.record(tx, {
          ...event, actorUserId: userId, requestId, resourceId: `/invite/${marker}`,
          details: unsafeDetails() as any,
        })
        expect(AuditLogDtoSchema.parse(log)).toEqual(log)
        expect(log.actorUserId).toBe(userId)
        expect(JSON.stringify(log)).not.toContain(marker)
        const { rows } = await tx.execute(sql`
          SELECT details, resource_id, to_jsonb(audit_logs)::text AS serialized
          FROM audit_logs WHERE id = ${log.id}
        `)
        expect(rows).toHaveLength(1)
        expect(rows[0]?.serialized).not.toContain(marker)
        expect(rows[0]?.resource_id).toBe('/invite/[REDACTED]')
        expect(rows[0]?.details).toEqual(log.details)
        expect(rows[0]?.details).toMatchObject({ safe: safeFields, fields: { token: '[REDACTED]' } })
        throw rollback
      }).catch(error => {
        if (error !== rollback) throw error
      })
      expect(await db.select().from(auditLogs).where(eq(auditLogs.requestId, requestId))).toEqual([])
      expect(await db.select().from(users).where(eq(users.id, userId))).toEqual([])
    } finally {
      await db.$client.end()
    }
  },
  30_000,
)
