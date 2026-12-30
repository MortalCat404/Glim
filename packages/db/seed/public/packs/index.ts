import { MOTION_DEMOS } from './motion.js'
import { CAMERA_DEMOS } from './camera.js'
import { UI_DEMOS } from './ui.js'
import { LP_DEMOS } from './lp.js'
import { PHOTO_DEMOS } from './photo.js'
import { MOTION2_DEMOS } from './motion2.js'
import { LP2_DEMOS } from './lp2.js'
import { CAMERA2_DEMOS } from './camera2.js'
import { ARTSTYLE_DEMOS } from './artstyle.js'
import { DIAGRAM_DEMOS } from './diagram.js'
import { LP3_DEMOS } from './lp3.js'
import type { SeedMotionDemo } from './stage.js'

export { type SeedMotionDemo } from './stage.js'

export const EXTENDED_MOTION_DEMOS: SeedMotionDemo[] = [
  ...MOTION_DEMOS,
  ...CAMERA_DEMOS,
  ...UI_DEMOS,
  ...LP_DEMOS,
  ...PHOTO_DEMOS,
  ...MOTION2_DEMOS,
  ...LP2_DEMOS,
  ...CAMERA2_DEMOS,
  ...ARTSTYLE_DEMOS,
  ...DIAGRAM_DEMOS,
  ...LP3_DEMOS,
]
