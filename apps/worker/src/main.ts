import { createDb } from '@glim/db'
import { AI_TAG_QUEUE, createMediaQueues, createStorageDriver, type AiTagJobPayload, type MediaJobPayload } from '@glim/storage'
import { PgBoss } from 'pg-boss'
import sharp from 'sharp'
import { handleAiTagJob } from './ai.js'
import { handleMediaBasicJob, handleMediaEnhanceJob, MEDIA_BASIC_QUEUE, MEDIA_ENHANCE_QUEUE } from './jobs.js'

if (process.getuid?.() === 0) throw new Error('Refusing to run media worker as root')
sharp.concurrency(2)
sharp.cache(false)
const db = createDb()
const storage = createStorageDriver()
const boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schedule: false })
boss.on('error', () => console.error('Media queue error'))
const deps = { db, storage, boss }
await boss.start()
await createMediaQueues(boss)
for (const [queue, handler] of [[MEDIA_BASIC_QUEUE, handleMediaBasicJob],
  [MEDIA_ENHANCE_QUEUE, handleMediaEnhanceJob]] as const) {
  await boss.work<MediaJobPayload>(queue, { localConcurrency: 1, batchSize: 1 }, async jobs => {
    for (const job of jobs) await handler(deps, job.data)
  })
}
const masterKey = process.env.MASTER_ENCRYPTION_KEY ?? process.env.AUTH_SECRET ?? ''
await boss.work<AiTagJobPayload>(AI_TAG_QUEUE, { localConcurrency: 1, batchSize: 1 }, async jobs => {
  for (const job of jobs) await handleAiTagJob({ db, storage, masterKey }, job.data)
})
async function shutdown() {
  await boss.stop({ graceful: true, timeout: 600_000 })
  await db.$client.end()
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, shutdown)
