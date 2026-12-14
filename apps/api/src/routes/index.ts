import type { StorageDriver } from '@glim/storage'
import type { PgBoss } from 'pg-boss'
import type { ApiApp, ApiDeps } from '../app.js'
import { registerAdminRoutes } from './admin.js'
import { registerAnnotationRoutes } from './annotations.js'
import { registerAssetIngestRoutes } from './assets.js'
import { registerCollectionRoutes } from './collections.js'
import { registerEventRoutes } from './events.js'
import { registerMedia } from './media.js'
import { registerPromptRoutes } from './prompts.js'
import { registerSearchRoutes } from './search.js'
import { registerTaxonomyRoutes } from './taxonomy.js'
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

export function registerBusinessRoutes(app: ApiApp, deps: ApiDeps, services?: { boss?: PgBoss }) {
  registerAdminRoutes(app, deps, services)
  registerAssetIngestRoutes(app, deps)
  registerAnnotationRoutes(app, deps)
  registerTaxonomyRoutes(app, deps)
  registerSearchRoutes(app, deps)
  registerEventRoutes(app, deps)
  registerPromptRoutes(app, deps)
  registerCollectionRoutes(app, deps)
}

export function apiRoutes(services: MediaServices) {
  return (app: ApiApp, deps: ApiDeps) => {
    registerUploads(app, deps, services)
    registerMedia(app, deps, services)
    registerBusinessRoutes(app, deps, services)
  }
}
