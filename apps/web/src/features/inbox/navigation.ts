import type { AssetDto } from '@glim/contracts'
import { ignoredKey } from '../capture/shortcuts.js'

export function inboxStep(event: KeyboardEvent): number {
  if (ignoredKey(event)) return 0
  const key = event.key.toLowerCase()
  return key === 'j' ? 1 : key === 'k' ? -1 : 0
}

export function media(item: AssetDto, variant: 'poster' | 'thumb_480' | 'original') {
  return `/media/${item.id}/${variant}/${item.currentVersion}`
}

export function preloadNeighbors(items: AssetDto[], index: number) {
  const images: HTMLImageElement[] = []
  for (const i of [index + 1, index - 1]) {
    const item = items[i]
    if (!item?.sha256 || item.processState !== 'READY') continue
    const image = new Image()
    image.decoding = 'async'
    image.src = media(item, item.mediaType === 'IMAGE' ? 'thumb_480' : 'poster')
    images.push(image)
  }
  return () => { for (const image of images) image.removeAttribute('src') }
}
