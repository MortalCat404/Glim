import { seedId } from './catalog.js'
import { PUBLIC_MOTION_DEMOS } from './motion-demos.js'

export interface PublicCollectionSeed {
  id: string
  slug: string
  name: string
  description: string
  isShared: boolean
  isFavorite: boolean
  isPinned: boolean
  items: {
    id: string
    collectionId: string
    assetId: string
    assetCode: string
    sortOrder: number
    note: string
  }[]
}

// Keep only UI Components as an unpinned shared example collection so it complements
// the 6 visual domains without crowding team boards in the sidebar.
const PACK_COLLECTIONS = [
  {
    slug: 'pack-ui',
    pack: 'ui',
    name: 'UI 组件模式',
    description: '弹窗、抽屉、标签页、滑块、分页、骨架屏与空状态等 24 种核心界面组件规范。',
  },
] as const

const RETIRED_PACK_SLUGS = [
  'pack-motion', 'pack-camera', 'pack-lp', 'pack-photo', 'pack-motion2',
  'pack-lp2', 'pack-camera2', 'pack-artstyle', 'pack-diagram', 'pack-lp3',
] as const

export const RETIRED_PUBLIC_COLLECTION_IDS: readonly string[] = RETIRED_PACK_SLUGS.map(
  slug => seedId(`collection/${slug}`),
)

export const PUBLIC_COLLECTIONS: PublicCollectionSeed[] = PACK_COLLECTIONS.map(def => {
  const collectionId = seedId(`collection/${def.slug}`)
  const members = PUBLIC_MOTION_DEMOS
    .filter(demo => demo.motionParams.extra?.pack === def.pack && typeof demo.motionParams.extra?.motionPromptId === 'string')
    .sort((a, b) => Number(a.motionParams.extra.motionPromptId) - Number(b.motionParams.extra.motionPromptId))
  return {
    id: collectionId,
    slug: def.slug,
    name: def.name,
    description: def.description,
    isShared: true,
    isFavorite: false,
    isPinned: false,
    items: members.map((demo, index) => ({
      id: seedId(`collection-item/${def.slug}/${demo.code}`),
      collectionId,
      assetId: demo.id,
      assetCode: demo.code,
      sortOrder: index + 1,
      note: `#${demo.motionParams.extra.motionPromptId} ${demo.title}`,
    })),
  }
})
