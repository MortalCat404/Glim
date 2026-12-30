import { rename, rm, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import {
  domainEvents, oauthAccessTokens, oauthClientAssertions, oauthRefreshTokens, passwordResets,
  sessions, uploadSessions, userInvites, verifications, type GlimDb,
} from '@glim/db'
import type { StorageDriver } from '@glim/storage'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { summarizeError, workerLogger, type WorkerLogger } from './logger.js'

export const DEFAULT_WORKER_HEALTH_FILE = '/tmp/glim-worker.health'
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 15_000
export const DEFAULT_GC_INITIAL_DELAY_MS = 60_000
export const DEFAULT_GC_INTERVAL_MS = 15 * 60_000

export interface MaintenanceSummary {
  abandonedUploadsCleaned: number
  expiredUploadRowsDeleted: number
  domainEventsDeleted: number
  expiredSessionsDeleted: number
  expiredTokensDeleted: number
  expiredInvitesDeleted: number
  expiredResetsDeleted: number
}

export interface MaintenanceDeps {
  db: GlimDb
  storage: StorageDriver
  logger?: WorkerLogger
  now?: () => Date
}

function isObjectMissing(error: unknown): boolean {
  const e = error as { code?: string; status?: number; $metadata?: { httpStatusCode?: number } } | null
  return Boolean(e && (e.code === 'ENOENT' || e.status === 404 || e.$metadata?.httpStatusCode === 404))
}

function deletedCount(result: unknown): number {
  if (Array.isArray(result)) return result.length
  if (result && typeof result === 'object') {
    const rowCount = (result as { rowCount?: unknown }).rowCount
    if (typeof rowCount === 'number') return rowCount
    const rows = (result as { rows?: unknown[] }).rows
    if (Array.isArray(rows)) return rows.length
  }
  return 0
}

export async function runMaintenanceSweep({
  db,
  storage,
  logger = workerLogger,
  now = () => new Date(),
}: MaintenanceDeps): Promise<MaintenanceSummary> {
  const current = now()
  const oneHourAgo = new Date(current.getTime() - 60 * 60_000)
  const oneDayAgo = new Date(current.getTime() - 24 * 60 * 60_000)
  const sevenDaysAgo = new Date(current.getTime() - 7 * 24 * 60 * 60_000)
  const thirtyDaysAgo = new Date(current.getTime() - 30 * 24 * 60 * 60_000)

  const summary: MaintenanceSummary = {
    abandonedUploadsCleaned: 0,
    expiredUploadRowsDeleted: 0,
    domainEventsDeleted: 0,
    expiredSessionsDeleted: 0,
    expiredTokensDeleted: 0,
    expiredInvitesDeleted: 0,
    expiredResetsDeleted: 0,
  }

  // 1. Delete expired temporary upload objects and mark their upload sessions EXPIRED.
  const staleUploads = await db
    .select({ id: uploadSessions.id, tmpStorageKey: uploadSessions.tmpStorageKey })
    .from(uploadSessions)
    .where(and(
      eq(uploadSessions.storageDriver, storage.driver),
      inArray(uploadSessions.status, ['INITIATED', 'UPLOADED']),
      lt(uploadSessions.expiresAt, oneHourAgo),
    ))
    .limit(100)

  for (const row of staleUploads) {
    if (!row.tmpStorageKey.startsWith('tmp-uploads/')) {
      logger.warn('worker.gc_skip_unexpected_key', { uploadSessionId: row.id })
      continue
    }
    try {
      await storage.deleteObject(row.tmpStorageKey)
    } catch (error) {
      if (!isObjectMissing(error)) {
        logger.warn('worker.gc_temp_delete_failed', { uploadSessionId: row.id, ...summarizeError(error) })
        continue
      }
    }
    const updated = await db
      .update(uploadSessions)
      .set({ status: 'EXPIRED', updatedAt: sql`now()` })
      .where(and(
        eq(uploadSessions.id, row.id),
        inArray(uploadSessions.status, ['INITIATED', 'UPLOADED']),
        lt(uploadSessions.expiresAt, oneHourAgo),
      ))
      .returning({ id: uploadSessions.id })
    if (updated.length > 0) summary.abandonedUploadsCleaned += 1
  }

  // 2. Prune old expired/aborted upload sessions (never COMPLETED rows or rows linked to an asset).
  summary.expiredUploadRowsDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${uploadSessions}
    WHERE ${uploadSessions.id} IN (
      SELECT ${uploadSessions.id} FROM ${uploadSessions}
      WHERE ${uploadSessions.status} IN ('EXPIRED', 'ABORTED')
        AND ${uploadSessions.assetId} IS NULL
        AND ${uploadSessions.expiresAt} < ${sevenDaysAgo}
      LIMIT 500
    )
  `))

  // 3. Prune domain events older than 24h in bounded batches.
  summary.domainEventsDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${domainEvents}
    WHERE ${domainEvents.id} IN (
      SELECT ${domainEvents.id} FROM ${domainEvents}
      WHERE ${domainEvents.occurredAt} < ${oneDayAgo}
      LIMIT 2000
    )
  `))

  // 4. Prune expired auth/OAuth rows (audit_logs and agent_grants are never deleted).
  summary.expiredSessionsDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${sessions}
    WHERE ${sessions.id} IN (
      SELECT ${sessions.id} FROM ${sessions}
      WHERE ${sessions.expiresAt} < ${sevenDaysAgo}
      LIMIT 500
    )
  `))

  const verificationsDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${verifications}
    WHERE ${verifications.id} IN (
      SELECT ${verifications.id} FROM ${verifications}
      WHERE ${verifications.expiresAt} < ${oneDayAgo}
      LIMIT 500
    )
  `))
  const assertionsDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${oauthClientAssertions}
    WHERE ${oauthClientAssertions.id} IN (
      SELECT ${oauthClientAssertions.id} FROM ${oauthClientAssertions}
      WHERE ${oauthClientAssertions.expiresAt} < ${oneDayAgo}
      LIMIT 500
    )
  `))
  const accessDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${oauthAccessTokens}
    WHERE ${oauthAccessTokens.id} IN (
      SELECT ${oauthAccessTokens.id} FROM ${oauthAccessTokens}
      WHERE ${oauthAccessTokens.expiresAt} IS NOT NULL
        AND ${oauthAccessTokens.expiresAt} < ${sevenDaysAgo}
      LIMIT 500
    )
  `))
  const refreshDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${oauthRefreshTokens}
    WHERE ${oauthRefreshTokens.id} IN (
      SELECT ${oauthRefreshTokens.id} FROM ${oauthRefreshTokens}
      WHERE ${oauthRefreshTokens.expiresAt} IS NOT NULL
        AND ${oauthRefreshTokens.expiresAt} < ${thirtyDaysAgo}
      LIMIT 500
    )
  `))
  summary.expiredTokensDeleted = verificationsDeleted + assertionsDeleted + accessDeleted + refreshDeleted

  summary.expiredInvitesDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${userInvites}
    WHERE ${userInvites.id} IN (
      SELECT ${userInvites.id} FROM ${userInvites}
      WHERE ${userInvites.expiresAt} < ${thirtyDaysAgo}
      LIMIT 500
    )
  `))

  summary.expiredResetsDeleted = deletedCount(await db.execute(sql`
    DELETE FROM ${passwordResets}
    WHERE ${passwordResets.id} IN (
      SELECT ${passwordResets.id} FROM ${passwordResets}
      WHERE ${passwordResets.expiresAt} < ${thirtyDaysAgo}
      LIMIT 500
    )
  `))

  const totalCleaned = Object.values(summary).reduce((acc, n) => acc + n, 0)
  if (totalCleaned > 0) {
    logger.info('worker.gc_complete', { ...summary })
  }
  return summary
}

export async function writeWorkerHeartbeat(
  db: Pick<GlimDb, 'execute'>,
  healthFile = DEFAULT_WORKER_HEALTH_FILE,
  now = () => Date.now(),
): Promise<number> {
  await db.execute(sql`select 1`)
  const timestamp = now()
  const tmpFile = `${healthFile}.tmp`
  await writeFile(tmpFile, `${timestamp}\n`, { mode: 0o600 })
  await rename(tmpFile, healthFile)
  return timestamp
}

export function startWorkerHeartbeat(options: {
  db: Pick<GlimDb, 'execute'>
  signal: AbortSignal
  healthFile?: string
  intervalMs?: number
  logger?: WorkerLogger
}): Promise<void> {
  const {
    db,
    signal,
    healthFile = DEFAULT_WORKER_HEALTH_FILE,
    intervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
    logger = workerLogger,
  } = options

  return (async () => {
    try {
      while (!signal.aborted) {
        try {
          await writeWorkerHeartbeat(db, healthFile)
        } catch (error) {
          logger.error('worker.heartbeat_failed', summarizeError(error))
        }
        await delay(intervalMs, undefined, { signal })
      }
    } catch {
      // Aborted during graceful shutdown.
    } finally {
      await rm(healthFile, { force: true }).catch(() => {})
      await rm(`${healthFile}.tmp`, { force: true }).catch(() => {})
    }
  })()
}

export function startMaintenanceLoop(options: MaintenanceDeps & {
  signal: AbortSignal
  initialDelayMs?: number
  intervalMs?: number
}): Promise<void> {
  const {
    signal,
    initialDelayMs = DEFAULT_GC_INITIAL_DELAY_MS,
    intervalMs = DEFAULT_GC_INTERVAL_MS,
    logger = workerLogger,
    ...deps
  } = options

  return (async () => {
    try {
      await delay(initialDelayMs, undefined, { signal })
      while (!signal.aborted) {
        try {
          await runMaintenanceSweep({ ...deps, logger })
        } catch (error) {
          logger.error('worker.gc_failed', summarizeError(error))
        }
        await delay(intervalMs, undefined, { signal })
      }
    } catch {
      // Aborted during graceful shutdown.
    }
  })()
}
