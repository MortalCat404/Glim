import { StorageDriverSchema } from '@glim/contracts'
import { AliyunOssStorageDriver, S3StorageDriver } from './cloud.js'
import type { StorageDriver } from './driver.js'
import { LocalStorageDriver } from './local.js'

export * from './driver.js'
export * from './keys.js'
export * from './local.js'
export * from './cloud.js'

export function createStorageDriver(env = process.env, signingSecret?: string): StorageDriver {
  function required(key: string) {
    const value = env[key]
    if (!value) throw new Error(`Missing ${key}`)
    return value
  }
  switch (StorageDriverSchema.parse(env.STORAGE_DRIVER ?? 'local')) {
    case 'local':
      return new LocalStorageDriver(env.LOCAL_STORAGE_ROOT || '/var/lib/glim/storage', signingSecret)
    case 's3':
      return new S3StorageDriver({
        endpoint: required('S3_ENDPOINT'), internalEndpoint: env.S3_INTERNAL_ENDPOINT || '',
        bucket: required('S3_BUCKET'), region: required('S3_REGION'), forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
        accessKeyId: required('S3_ACCESS_KEY_ID'), secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
      })
    case 'aliyun-oss':
      return new AliyunOssStorageDriver({
        endpoint: required('OSS_ENDPOINT'), internalEndpoint: env.OSS_INTERNAL_ENDPOINT || '',
        bucket: required('OSS_BUCKET'), region: required('OSS_REGION'),
        accessKeyId: required('OSS_ACCESS_KEY_ID'), accessKeySecret: required('OSS_ACCESS_KEY_SECRET'),
      })
  }
}
export * from './media-queue.js'
export * from './manifest.js'
