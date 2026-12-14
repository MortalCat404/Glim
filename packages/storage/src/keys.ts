import { MediaVariantSchema, type MediaVariant } from '@glim/contracts'

function segment(value: string) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw new Error('Invalid key segment')
  return value
}

function revision(version: number) {
  if (!Number.isSafeInteger(version) || version < 1) throw new Error('Invalid version')
  return version
}

function extension(ext: string) {
  if (!/^[a-z0-9]{1,10}$/.test(ext)) throw new Error('Invalid extension')
  return ext
}

export function checkedKey(key: string) {
  if (!key || key.length > 1024 || key.split('/').some(part =>
    !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(part) || part.length > 255)) {
    throw new Error('Invalid storage key')
  }
  return key
}

export function tempUploadKey(sessionId: string, randomKey: string) {
  return `tmp-uploads/${segment(sessionId)}/${segment(randomKey)}`
}

export function originalAssetKey(assetId: string, version: number, sha256: string, ext: string) {
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Invalid SHA-256')
  return `assets/originals/${segment(assetId)}/${revision(version)}/${sha256}.${extension(ext)}`
}

export function derivativeAssetKey(assetId: string, version: number, variant: Exclude<MediaVariant, 'original'>, ext: string) {
  const name = MediaVariantSchema.exclude(['original']).parse(variant)
  return `assets/derivatives/${segment(assetId)}/${revision(version)}/${name}.${extension(ext)}`
}
