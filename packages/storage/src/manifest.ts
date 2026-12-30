import type { MediaVariant } from '@glim/contracts'
import { derivativeAssetKey } from './keys.js'

// The first extension is the canonical suffix of the immutable object.
export const mediaExtensions: ReadonlyMap<string, readonly string[]> = new Map([
  ['image/png', ['png']], ['image/jpeg', ['jpg', 'jpeg']], ['image/webp', ['webp']],
  ['image/avif', ['avif']], ['image/gif', ['gif']], ['video/mp4', ['mp4']],
  ['video/quicktime', ['mov', 'qt']], ['video/webm', ['webm']],
])

export type Derivative = Exclude<MediaVariant, 'original'>
export interface StoredDerivative { storageKey: string; sizeBytes: number; sha256: string }
export type MediaManifest = Partial<Record<Derivative, StoredDerivative>> & {
  coverOnly?: boolean
  retry?: number
  shotBoundariesMs?: number[]
  enhanceError?: 'MEDIA_ENHANCE_FAILED'
}

export function readManifest(input: unknown): MediaManifest {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid media manifest')
  return input as MediaManifest
}

export function derivativeKey(assetId: string, version: number, variant: Derivative) {
  return derivativeAssetKey(assetId, version, variant, variant === 'clip_preview' ? 'mp4' : 'webp')
}
