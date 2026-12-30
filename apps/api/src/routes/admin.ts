import {
  AiSettingsError, assertAssetAiEligible, getAiEngineSettings, getInstanceSettings, lockAiEngineEnabled,
  testAiEngineConnection, updateAiEngineSettings,
} from '@glim/ai'
import {
  AgentGrantDtoSchema, AuditActionSchema, AuditLogDtoSchema, AuditOutcomeSchema, UserDtoSchema, UserRoleSchema,
} from '@glim/contracts'
import { auditService } from '@glim/core/audit'
import { agentGrants, annotations, assets, auditLogs, domainEvents, users } from '@glim/db'
import { enqueueAiTagJob } from '@glim/storage'
import { and, desc, eq, inArray, isNull, notExists, or, sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { fromDrizzle, type PgBoss } from 'pg-boss'
import { z } from 'zod'
import type { ApiApp, ApiDeps } from '../app.js'
import { AuthError, lockAndRequireAdmin, requireAdmin, requireRemainingAdmin } from '../auth/common.js'
import { resolveWebActor, userDto, type ApiEnv } from '../auth/middleware.js'

const auditQuery = z.strictObject({
  action: AuditActionSchema.optional(), outcome: AuditOutcomeSchema.optional(),
  actorUserId: UserDtoSchema.shape.id.optional(), cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})
const cursorParts = z.tuple([z.iso.datetime(), z.uuid()])
const backfillInput = z.strictObject({ limit: z.int().min(1).max(200).default(50) })
const roleInput = z.strictObject({ role: UserRoleSchema })
// A JS Date loses the microseconds required for a stable PG keyset cursor.
const cursorTime = sql<string>`to_char(${auditLogs.createdAt} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

function auditDto(row: typeof auditLogs.$inferSelect & { actorName?: string | null; actorEmail?: string | null }) {
  return AuditLogDtoSchema.parse({
    ...row, createdAt: row.createdAt.toISOString(), tool: row.tool ?? undefined,
    resourceType: row.resourceType ?? undefined, resourceId: row.resourceId ?? undefined,
    errorCode: row.errorCode ?? undefined, details: row.details ?? undefined,
  })
}

async function body(c: Context<ApiEnv>, optional = false): Promise<unknown> {
  const text = await c.req.text()
  if (optional && !text.length) return {}
  if (c.req.header('Content-Type')?.split(';')[0]?.trim() !== 'application/json') {
    throw new AuthError('UNSUPPORTED_MEDIA_TYPE', 415)
  }
  try { return JSON.parse(text) } catch { throw new AuthError('VALIDATION_ERROR') }
}

export function registerAdminRoutes(app: ApiApp, deps: ApiDeps, services?: { boss?: PgBoss }) {
  const { db, config } = deps
  async function web(c: Context<ApiEnv>) {
    c.header('Cache-Control', 'private, no-store')
    if (c.req.header('Sec-Fetch-Site') === 'cross-site' || c.req.raw.headers.has('authorization')) {
      throw new AuthError('FORBIDDEN', 403)
    }
    return resolveWebActor(c, deps)
  }
  async function admin(c: Context<ApiEnv>) {
    const actor = await web(c)
    requireAdmin(actor)
    return actor
  }

  app.get('/api/v1/admin/users', async c => {
    await admin(c)
    const rows = await db.select().from(users).orderBy(desc(users.createdAt), desc(users.id))
    return c.json({ items: rows.map(userDto) })
  })

  app.patch('/api/v1/admin/users/:id/role', async c => {
    const actor = await admin(c)
    const target = UserDtoSchema.shape.id.parse(c.req.param('id'))
    const { role } = roleInput.parse(await body(c))
    const user = await db.transaction(async tx => {
      const locked = await lockAndRequireAdmin(tx, actor.userId, [target], true)
      const current = locked.get(target)
      if (!current) throw new AuthError('NOT_FOUND', 404)
      if (role !== 'ADMIN') requireRemainingAdmin(locked, current)
      const [updated] = await tx.update(users).set({ role, updatedAt: sql`now()` })
        .where(eq(users.id, target)).returning()
      // Auth user IDs are opaque while domain event resource IDs are UUIDs.
      await tx.insert(domainEvents).values({ type: 'USER_CHANGED', resourceId: z.uuid().safeParse(target).data ?? null })
      await auditService.record(tx, {
        action: 'USER_ROLE_CHANGE', outcome: 'SUCCESS', actorType: 'web', actorUserId: actor.userId,
        requestId: c.get('requestId'), resourceType: 'USER', resourceId: target,
        details: { previousRole: current.role, role },
      })
      return userDto(updated!)
    })
    return c.json(user)
  })

  app.get('/api/v1/admin/grants', async c => {
    await admin(c)
    const rows = await db.select({ grant: agentGrants, userEmail: users.email, userName: users.name })
      .from(agentGrants).innerJoin(users, eq(agentGrants.userId, users.id))
      .orderBy(desc(agentGrants.createdAt), desc(agentGrants.id))
    return c.json({ items: rows.map(({ grant, userEmail, userName }) => ({
      ...AgentGrantDtoSchema.strip().parse({
        ...grant, createdAt: grant.createdAt.toISOString(), expiresAt: grant.expiresAt?.toISOString() ?? null,
        lastUsedAt: grant.lastUsedAt?.toISOString() ?? null, revokedAt: grant.revokedAt?.toISOString() ?? null,
      }), userEmail, userName,
    })) })
  })

  app.get('/api/v1/admin/audit', async c => {
    await admin(c)
    const { action, outcome, actorUserId, cursor, limit } = auditQuery.parse(c.req.query())
    const boundary = cursor === undefined ? null : cursorParts.parse(cursor.split('|'))
    const rows = await db.select({
      log: auditLogs, time: cursorTime, actorName: users.name, actorEmail: users.email,
    }).from(auditLogs).leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(and(action && eq(auditLogs.action, action), outcome && eq(auditLogs.outcome, outcome),
        actorUserId ? eq(auditLogs.actorUserId, actorUserId) : undefined,
        boundary ? sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (${boundary[0]}::timestamptz, ${boundary[1]}::uuid)` : undefined))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(limit + 1)
    const last = rows[limit - 1]
    const nextCursor = last && rows.length > limit ? `${last.time}|${last.log.id}` : null
    const items = rows.slice(0, limit).map(({ log, actorName, actorEmail }) =>
      auditDto({ ...log, actorName, actorEmail }))
    return c.json({ items, nextCursor })
  })

  app.get('/api/v1/admin/ai', async c => {
    await admin(c)
    return c.json(await getAiEngineSettings(db))
  })

  app.put('/api/v1/admin/ai', async c => {
    const actor = await admin(c)
    try {
      const input = await body(c)
      return c.json(await db.transaction(async tx => {
        await lockAndRequireAdmin(tx, actor.userId)
        return updateAiEngineSettings(tx, actor, input, {
          masterKey: config.masterEncryptionKey ?? '', requestId: c.get('requestId'),
        })
      }))
    } catch (error) {
      if (error instanceof AiSettingsError) throw new AuthError(error.code, error.code === 'INSUFFICIENT_ROLE' ? 403 : 400)
      throw error
    }
  })

  app.post('/api/v1/admin/ai/test', async c => {
    await admin(c)
    try {
      return c.json(await testAiEngineConnection(db, await body(c), {
        masterKey: config.masterEncryptionKey ?? '', selfHostedAllowedHosts: config.selfHostedAllowedHosts ?? [],
      }))
    } catch (error) {
      if (error instanceof AiSettingsError) throw new AuthError(error.code, 400)
      throw error
    }
  })

  app.post('/api/v1/admin/ai/backfill', async c => {
    const actor = await admin(c)
    const { limit } = backfillInput.parse(await body(c, true))
    const requestId = c.get('requestId')
    return c.json(await db.transaction(async tx => {
      await lockAndRequireAdmin(tx, actor.userId)
      if (!await lockAiEngineEnabled(tx)) throw new AuthError('AI_ENGINE_DISABLED')
      // Team assets take priority in the bounded scan. Project rows can only
      // contribute to the anonymous blocked count, never to the queue.
      const candidates = await tx.select({ assetId: assets.id, version: assets.currentVersion }).from(assets)
        .where(and(eq(assets.status, 'ACTIVE'), inArray(assets.spaceType, ['TEAM_PUBLIC', 'PROJECT_SPACE']),
          eq(assets.processState, 'READY'),
          notExists(tx.select({ id: annotations.id }).from(annotations)
            .where(and(eq(annotations.assetId, assets.id), isNull(annotations.rejectedAt))))))
        .orderBy(desc(sql`${assets.spaceType} = 'TEAM_PUBLIC'`), desc(assets.createdAt), desc(assets.id))
        .limit(limit).for('update', { skipLocked: true })
      let queuedCount = 0
      let skippedConfidentialCount = 0
      for (const candidate of candidates) {
        const decision = await assertAssetAiEligible(tx, candidate.assetId, candidate.version)
        if (!decision.eligible) {
          if (decision.reason === 'AI_ENGINE_DISABLED') throw new AuthError('AI_ENGINE_DISABLED')
          if (decision.reason === 'CONFIDENTIAL_BLOCKED') skippedConfidentialCount++
          continue
        }
        if (decision.asset.spaceType !== 'TEAM_PUBLIC') continue
        if (services?.boss && await enqueueAiTagJob(fromDrizzle(tx, sql), { ...candidate, requestId }, services.boss)) {
          queuedCount++
        }
      }
      const details = { queuedCount, skippedConfidentialCount }
      await auditService.record(tx, {
        action: 'AI_BACKFILL', outcome: 'SUCCESS', actorType: 'web', actorUserId: actor.userId,
        resourceType: 'SETTINGS', requestId, details,
      })
      return details
    }))
  })

  app.get('/api/v1/settings/instance', async c => {
    await web(c)
    return c.json(await getInstanceSettings(db, {
      sandboxEnabled: Boolean(config.sandboxOrigin), storageDriver: config.storageDriver ?? 'local',
    }))
  })

  app.get('/api/v1/agents/activity', async c => {
    const actor = await web(c)
    const limit = z.coerce.number().int().min(1).max(100).default(30).parse(c.req.query('limit'))
    const rows = await db.select().from(auditLogs).where(and(eq(auditLogs.actorUserId, actor.userId),
      or(eq(auditLogs.actorType, 'mcp'), inArray(auditLogs.action, ['GRANT_CREATE', 'GRANT_REVOKE']))))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(limit)
    // Self-service activity must not reveal the internal reason for an invisible reference.
    return c.json({ items: rows.map(row => {
      const dto = auditDto(row)
      if (dto.action === 'MCP_TOOL_CALL' && dto.outcome === 'DENIED' && dto.details?.publicCode === 'NOT_FOUND') {
        dto.errorCode = 'NOT_FOUND'
        delete dto.details
      }
      return dto
    }) })
  })
}
