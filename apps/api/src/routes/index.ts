import type { StorageDriver } from '@glim/storage'
import type { PgBoss } from 'pg-boss'
import type { ApiApp, ApiDeps } from '../app.js'
import { registerMedia } from './media.js'
import { registerUploads } from './uploads.js'

export interface MediaServices {
  storage: StorageDriver
  boss: PgBoss
  accelMode?: 'direct' | 'nginx'
}

export function mediaRoutes(services: MediaServices) {
  return (app: ApiApp, deps: ApiDeps) => {
    registerUploads(app, deps, services)
    registerMedia(app, deps, services)
  }
}
