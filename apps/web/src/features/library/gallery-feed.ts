import type { MediaType } from '@glim/contracts'
import type { UseInfiniteQueryResult } from '@tanstack/react-query'
import type { VirtualItem } from '@tanstack/react-virtual'
import { isBookmark } from '../detail/AssetPreview.js'
import type { GalleryAsset } from '../search/api.js'

export function librarySearchPath(criteria: string, cursor: string): `/search?${string}` {
  const continuation = cursor === '' ? '' : '&cursor=' + encodeURIComponent(cursor) + '&includeTotal=0'
  return `/search?${criteria}${continuation}`
}

type PageState = Pick<UseInfiniteQueryResult, 'hasNextPage' | 'isFetchingNextPage' | 'isFetchNextPageError' | 'isPending' | 'isFetching'>

export function canPrefetch(search: PageState) {
  return search.hasNextPage && !search.isFetchingNextPage && !search.isFetchNextPageError
    && !search.isPending && !search.isFetching
}

export function needsNextPage(lastIndex: number, count: number, lanes: number, height: number, viewport: number) {
  return lastIndex >= count - lanes * 4 || height < viewport * 1.5
}

// TanStack Virtual v3.20 multiplies overscan by the lane count (two rows = lanes * 2 items).
export const overscanRows = 2

// Text-only cards have no media to warm. Outside the visible range, reserve
// their exact slot without mounting a full diagram or link toolbar.
export function reserveTextSlot(asset: GalleryAsset, index: number, range: { startIndex: number; endIndex: number } | null) {
  return range !== null && (index < range.startIndex || index > range.endIndex)
    && ((asset.motionKind === 'IDEA' && !asset.thumbHash) || isBookmark(asset))
}

const skeletonAspects = [3 / 4, 10 / 16, 1, 5 / 4]
export const MIN_CARD_ASPECT = 0.4
export const MAX_CARD_ASPECT = 2.4

export function clampCardAspect(width: number | null | undefined, height: number | null | undefined): number | undefined {
  if (!width || !height || width <= 0 || height <= 0) return undefined
  return Math.min(MAX_CARD_ASPECT, Math.max(MIN_CARD_ASPECT, height / width))
}

export function galleryLayout(width: number, pure: boolean, media?: MediaType) {
  const gap = pure ? 10 : 16
  const minWidth = media === 'VIDEO' ? 300 : pure ? 240 : 252
  const lanes = Math.min(5, Math.max(1, Math.floor((width + gap) / minWidth)))
  const size = (width - gap * (lanes - 1)) / lanes
  // Never forcibly crop assets to a rigid frame in Library; honor each asset's
  // natural aspect ratio and fall back to media defaults only when dimensionless.
  const fixedRatio: string | undefined = undefined
  const defaultAspect = media === 'VIDEO' ? 9 / 16 : media === 'UI_MOTION' ? 3 / 4 : undefined
  const caption = pure ? 0 : 58 // Matches .gl-caption. measureElement rounds to whole pixels.
  function estimate(item: Pick<GalleryAsset, 'width' | 'height'>) {
    const aspect = clampCardAspect(item.width, item.height) ?? defaultAspect ?? 3 / 4
    return Math.round(size * aspect) + caption
  }

  // Continue each lane from its own tail, including lanes shorter than the tallest card.
  function skeletons(cells: readonly VirtualItem[], margin: number) {
    const ends = new Array<number>(lanes).fill(0)
    let remaining = lanes
    for (let i = cells.length - 1; i >= 0 && remaining; i--) {
      const { lane, end } = cells[i]!
      if (!ends[lane]) {
        ends[lane] = end - margin + gap
        remaining--
      }
    }
    return Array.from({ length: lanes * (cells.length ? 2 : 3) }, (_, index) => {
      const lane = index % lanes
      const top = ends[lane]!
      const aspect = defaultAspect ?? skeletonAspects[(lane + Math.floor(index / lanes)) % skeletonAspects.length]!
      const height = Math.round(size * aspect)
      ends[lane] = top + height + caption + gap
      return { top, left: lane * (size + gap), width: size, height }
    })
  }

  return { lanes, gap, size, fixedRatio, estimate, skeletons }
}

export function aboveViewport(item: VirtualItem, _delta: number, list: { scrollOffset: number | null }) {
  // Include backward scroll. A card spanning the fold changes below the anchor.
  return item.end <= (list.scrollOffset ?? 0)
}
