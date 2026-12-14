// Shared producer contract. The API never loads the worker's native codecs.
export const MEDIA_BASIC_QUEUE = 'media-basic'
export const MEDIA_ENHANCE_QUEUE = 'media-enhance'
export const PROC_VERSION = 'v1'
export type MediaQueueName = typeof MEDIA_BASIC_QUEUE | typeof MEDIA_ENHANCE_QUEUE
export interface MediaJobPayload { assetId: string; version: number; retry?: number }

interface QueueClient<Database> {
  send(name: string, data: MediaJobPayload, options: {
    db: Database; singletonKey: string; expireInSeconds: number; retryLimit: number
  }): Promise<string | null>
}

export async function createMediaQueues(boss: {
  createQueue(name: string, options: { policy: 'exclusive' }): Promise<unknown>
}) {
  for (const name of [MEDIA_BASIC_QUEUE, MEDIA_ENHANCE_QUEUE]) {
    await boss.createQueue(name, { policy: 'exclusive' })
  }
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
