// Shared producer contract. The API never loads the worker's native codecs.
export const MEDIA_BASIC_QUEUE = 'media-basic'
export const MEDIA_ENHANCE_QUEUE = 'media-enhance'
export const AI_TAG_QUEUE = 'ai-tag'
export const PROC_VERSION = 'v1'
export type MediaQueueName = typeof MEDIA_BASIC_QUEUE | typeof MEDIA_ENHANCE_QUEUE
export interface MediaJobPayload { assetId: string; version: number; retry?: number }
export interface AiTagJobPayload { assetId: string; version: number; requestId?: string }

interface QueueClient<Database, Payload = MediaJobPayload> {
  send(name: string, data: Payload, options: {
    db: Database; singletonKey: string; expireInSeconds: number; retryLimit: number
  }): Promise<string | null>
}

export async function createMediaQueues(boss: {
  createQueue(name: string, options: { policy: 'exclusive' }): Promise<unknown>
}) {
  for (const name of [MEDIA_BASIC_QUEUE, MEDIA_ENHANCE_QUEUE, AI_TAG_QUEUE]) {
    await boss.createQueue(name, { policy: 'exclusive' })
  }
}

// A simultaneous backfill and READY transition can legitimately collide.
// pg-boss returns null when the same revision already has a pending job.
export function enqueueAiTagJob<Database>(db: Database, payload: AiTagJobPayload, boss: QueueClient<Database, AiTagJobPayload>) {
  const singletonKey = `${payload.assetId}:${payload.version}:${AI_TAG_QUEUE}:${PROC_VERSION}`
  return boss.send(AI_TAG_QUEUE, payload, { db, singletonKey, expireInSeconds: 180, retryLimit: 0 })
}

// The adapter is mandatory. Never fall back to a separate pool for a business mutation.
export async function enqueueMediaJob<Database>(db: Database, payload: MediaJobPayload,
  boss: QueueClient<Database>, queue: MediaQueueName = MEDIA_BASIC_QUEUE) {
  const { assetId, version, retry } = payload
  const suffix = retry ? `:retry-${retry}` : ''
  const singletonKey = `${assetId}:${version}:${queue}:${PROC_VERSION}${suffix}`
  const jobId = await boss.send(queue, payload, { db, singletonKey, expireInSeconds: 900, retryLimit: 0 })
  if (!jobId) throw new Error('Media job was not inserted')
  return jobId
}
