import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GlimDb } from '@glim/db'
import type { StorageDriver } from '@glim/storage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkerLogger, sanitizeLogText } from '../logger.js'
import { runMaintenanceSweep, startWorkerHeartbeat, writeWorkerHeartbeat } from '../maintenance.js'

describe('worker logging, heartbeat and maintenance GC', () => {
  let dir: string
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'glim-maint-')) })
  afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

  it('redacts sensitive data in worker structured logs', () => {
    const lines: string[] = []
    const logger = createWorkerLogger(line => lines.push(line))
    logger.error('worker.test', {
      detail: 'GET https://oss.example.com/a?X-Amz-Signature=secret-sig Bearer secret-tok',
    })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('https://oss.example.com/a')
    expect(lines[0]).not.toContain('secret-sig')
    expect(lines[0]).not.toContain('secret-tok')
    expect(sanitizeLogText('/reset-password/raw123')).toBe('/reset-password/[REDACTED]')
  })

  it('writes atomic heartbeat files after DB check and removes them on shutdown', async () => {
    const healthFile = join(dir, 'worker.health')
    const execute = vi.fn(async () => [{ '?column?': 1 }])
    const mockDb = { execute } as unknown as Pick<GlimDb, 'execute'>
    const ts = await writeWorkerHeartbeat(mockDb, healthFile, () => 1_700_000_000_000)
    expect(ts).toBe(1_700_000_000_000)
    expect((await readFile(healthFile, 'utf8')).trim()).toBe('1700000000000')

    const controller = new AbortController()
    const loop = startWorkerHeartbeat({
      db: mockDb,
      signal: controller.signal,
      healthFile,
      intervalMs: 60_000,
    })
    await new Promise(resolve => setTimeout(resolve, 25))
    controller.abort()
    await loop
    await expect(readFile(healthFile, 'utf8')).rejects.toThrow()
  })

  it('cleans abandoned temp-upload objects, skips non-temp keys or transient errors, and prunes expired rows', async () => {
    const rows = [
      { id: 'u1', tmpStorageKey: 'tmp-uploads/s1/a.png' },
      { id: 'u2', tmpStorageKey: 'tmp-uploads/s2/b.png' },
      { id: 'u3', tmpStorageKey: 'tmp-uploads/s3/c.png' },
      { id: 'u4', tmpStorageKey: 'assets/originals/should-never-delete.png' },
    ]
    const updatedIds: string[] = []
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => rows,
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => {
              const id = `row-${updatedIds.length + 1}`
              updatedIds.push(id)
              return [{ id }]
            },
          }),
        }),
      }),
      execute: vi.fn()
        .mockResolvedValueOnce({ rowCount: 3 }) // expired upload_sessions
        .mockResolvedValueOnce({ rowCount: 12 }) // domain_events
        .mockResolvedValueOnce({ rowCount: 2 }) // sessions
        .mockResolvedValueOnce({ rowCount: 1 }) // verifications
        .mockResolvedValueOnce({ rowCount: 0 }) // oauth_client_assertions
        .mockResolvedValueOnce({ rowCount: 4 }) // oauth_access_tokens
        .mockResolvedValueOnce({ rowCount: 1 }) // oauth_refresh_tokens
        .mockResolvedValueOnce({ rowCount: 2 }) // user_invites
        .mockResolvedValueOnce({ rowCount: 1 }), // password_resets
    } as unknown as GlimDb

    const deleteObject = vi.fn(async (key: string) => {
      if (key.endsWith('b.png')) throw Object.assign(new Error('not found'), { code: 'ENOENT' })
      if (key.endsWith('c.png')) throw new Error('S3 503 temporary outage')
    })
    const storage = { driver: 'local', deleteObject } as unknown as StorageDriver
    const lines: string[] = []
    const logger = createWorkerLogger(line => lines.push(line))

    const summary = await runMaintenanceSweep({ db, storage, logger })

    expect(deleteObject).toHaveBeenCalledTimes(3)
    expect(deleteObject).toHaveBeenCalledWith('tmp-uploads/s1/a.png')
    expect(deleteObject).toHaveBeenCalledWith('tmp-uploads/s2/b.png')
    expect(deleteObject).toHaveBeenCalledWith('tmp-uploads/s3/c.png')
    expect(deleteObject).not.toHaveBeenCalledWith('assets/originals/should-never-delete.png')
    expect(summary).toEqual({
      abandonedUploadsCleaned: 2,
      expiredUploadRowsDeleted: 3,
      domainEventsDeleted: 12,
      expiredSessionsDeleted: 2,
      expiredTokensDeleted: 6,
      expiredInvitesDeleted: 2,
      expiredResetsDeleted: 1,
    })
    expect(lines.some(line => line.includes('worker.gc_skip_unexpected_key'))).toBe(true)
    expect(lines.some(line => line.includes('worker.gc_temp_delete_failed'))).toBe(true)
    expect(lines.some(line => line.includes('worker.gc_complete'))).toBe(true)
  })
})
