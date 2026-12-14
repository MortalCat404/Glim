import { createDb } from '@glim/db'
import { createMediaQueues, createStorageDriver } from '@glim/storage'
import { serve } from '@hono/node-server'
import { PgBoss } from 'pg-boss'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { mediaRoutes } from './routes/index.js'

const config = loadConfig()
const db = createDb()
const storage = createStorageDriver(process.env, config.authSecret)
const boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, supervise: false, schedule: false })
boss.on('error', () => console.error('Media queue error'))
await boss.start()
await createMediaQueues(boss)
const app = createApp({ db, config, registerRoutes: mediaRoutes({ storage, boss, accelMode: config.accelMode }) })
const server = serve({ fetch: app.fetch, port: config.port })
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => { void Promise.all([boss.stop(), db.$client.end()]) }))
}
