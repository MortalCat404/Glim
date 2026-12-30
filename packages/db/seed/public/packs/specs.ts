import { ART_DIAGRAM_SPECS } from './specs/art-diagram.js'
import { CAMERA_PHOTO_SPECS } from './specs/camera-photo.js'
import { MOTION_SPECS } from './specs/motion.js'
import type { SeedAssetSpec } from './specs/types.js'
import { UI_LP_SPECS } from './specs/ui-lp.js'

export type { SeedAssetSpec } from './specs/types.js'

// Complete curated technical specs & AI adaptation guides for all 266 UI_MOTION seed assets.
export const SEED_ASSET_SPECS: Record<string, SeedAssetSpec> = {
  ...MOTION_SPECS,
  ...CAMERA_PHOTO_SPECS,
  ...UI_LP_SPECS,
  ...ART_DIAGRAM_SPECS,
}
