import { createDb } from '@glim/db'
import { AI_TAG_QUEUE, createMediaQueues, createStorageDriver, type AiTagJobPayload, type MediaJobPayload } from '@glim/storage'
import { PgBoss } from 'pg-boss'
import sharp from 'sharp'
import { handleAiTagJob } from './ai.js'
import { handleMediaBasicJob, handleMediaEnhanceJob, MEDIA_BASIC_QUEUE, MEDIA_ENHANCE_QUEUE } from './jobs.js'
import { summarizeError, workerLogger } from './logger.js'
import {
  DEFAULT_WORKER_HEALTH_FILE, startMaintenanceLoop, startWorkerHeartbeat, writeWorkerHeartbeat,
} from './maintenance.js'

if (process.getuid?.() === 0) throw new Error('Refusing to run media worker as root')
sharp.concurrency(2)
sharp.cache(false)
const db = createDb()
const storage = createStorageDriver()
const boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schedule: false })
boss.on('error', error => workerLogger.error('worker.queue_error', summarizeError(error)))
const deps = { db, storage, boss, logger: workerLogger }
await boss.start()
await createMediaQueues(boss)
for (const [queue, handler] of [[MEDIA_BASIC_QUEUE, handleMediaBasicJob],
  [MEDIA_ENHANCE_QUEUE, handleMediaEnhanceJob]] as const) {
  await boss.work<MediaJobPayload>(queue, { localConcurrency: 1, batchSize: 1 }, async jobs => {
    for (const job of jobs) await handler(deps, job.data)
  })
}
const masterKey = process.env.MASTER_ENCRYPTION_KEY?.trim() ?? ''
await boss.work<AiTagJobPayload>(AI_TAG_QUEUE, { localConcurrency: 1, batchSize: 1 }, async jobs => {
  for (const job of jobs) {
    try {
      await handleAiTagJob({ db, storage, masterKey }, job.data)
    } catch (error) {
      workerLogger.error('worker.ai_job_failed', {
        assetId: job.data.assetId,
        version: job.data.version,
        ...summarizeError(error),
      })
      throw error
    }
  }
})

const healthFile = process.env.WORKER_HEALTH_FILE?.trim() || DEFAULT_WORKER_HEALTH_FILE
await writeWorkerHeartbeat(db, healthFile)
const shutdownController = new AbortController()
const heartbeatLoop = startWorkerHeartbeat({ db, signal: shutdownController.signal, healthFile, logger: workerLogger })
const maintenanceLoop = startMaintenanceLoop({ db, storage, signal: shutdownController.signal, logger: workerLogger })
workerLogger.info('worker.started', { storageDriver: storage.driver })

let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  workerLogger.info('worker.shutdown_start', { signal })
  shutdownController.abort()
  await Promise.allSettled([heartbeatLoop, maintenanceLoop])
  const results = await Promise.allSettled([
    boss.stop({ graceful: true, timeout: 600_000 }),
    db.$client.end(),
  ])
  for (const result of results) {
    if (result.status === 'rejected') {
      workerLogger.error('worker.shutdown_error', summarizeError(result.reason))
    }
  }
  workerLogger.info('worker.shutdown_complete', { signal })
}
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => { void shutdown(signal) })
}
