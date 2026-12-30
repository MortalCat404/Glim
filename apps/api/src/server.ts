import { createDb } from '@glim/db'
import { createMediaQueues, createStorageDriver } from '@glim/storage'
import { serve } from '@hono/node-server'
import { PgBoss } from 'pg-boss'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { apiLogger, summarizeError } from './logger.js'
import { apiRoutes } from './routes/index.js'

const config = loadConfig()
const db = createDb()
const storage = createStorageDriver(process.env, config.authSecret)
const boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, supervise: false, schedule: false })
boss.on('error', error => apiLogger.error('api.queue_error', summarizeError(error)))
await boss.start()
await createMediaQueues(boss)
const shutdownController = new AbortController()
const app = createApp({
  db, config, logger: apiLogger, shutdownSignal: shutdownController.signal,
  registerRoutes: apiRoutes({ storage, boss, accelMode: config.accelMode }),
})
const server = serve({ fetch: app.fetch, port: config.port })
apiLogger.info('api.started', {
  port: config.port,
  accelMode: config.accelMode,
  storageDriver: config.storageDriver,
})

let stopping = false
async function gracefulShutdown(signal: string) {
  if (stopping) return
  stopping = true
  apiLogger.info('api.shutdown_start', { signal })
  shutdownController.abort()
  await new Promise<void>(resolve => {
    const forceTimer = setTimeout(resolve, 8_000)
    forceTimer.unref()
    server.close(() => {
      clearTimeout(forceTimer)
      resolve()
    })
    ;(server as { closeIdleConnections?: () => void }).closeIdleConnections?.()
  })
  const results = await Promise.allSettled([boss.stop(), db.$client.end()])
  for (const result of results) {
    if (result.status === 'rejected') {
      apiLogger.error('api.shutdown_error', summarizeError(result.reason))
    }
  }
  apiLogger.info('api.shutdown_complete', { signal })
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { void gracefulShutdown(signal) })
}
