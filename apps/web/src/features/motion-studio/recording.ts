import {
  InitUploadRequestSchema, InitUploadResponseSchema, MotionParamsSchema,
  type CreateAssetRequest, type MotionParams,
} from '@glim/contracts'
import { captureApi, request } from '../capture/api.js'

export const presets = {
  linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1],
}
export function curvePoints(value: string) {
  if (Object.hasOwn(presets, value)) return presets[value as keyof typeof presets]
  const parts = /^cubic-bezier\(([^()]+)\)$/.exec(value)?.[1]?.split(',').map(n => n.trim())
  if (parts?.length !== 4 || !parts.every(n => /^[-+]?(?:\d*\.)?\d+$/.test(n))) return
  const points = parts.map(Number)
  if (points.every((n, i) => Number.isFinite(n) && (i % 2 === 1 || (n >= 0 && n <= 1)))) return points
}

export function motionParams(data: FormData): MotionParams | undefined {
  const easing = String(data.get('easing') ?? '').trim()
  if (easing && !curvePoints(easing)) throw new Error('INVALID_EASING')
  const spring = Object.fromEntries(['stiffness', 'damping', 'mass']
    .filter(key => data.get(key)).map(key => [key, Number(data.get(key))]))
  const params = {
    ...(data.get('durationMs') && { durationMs: Number(data.get('durationMs')) }),
    ...(easing && { easing }),
    ...(Object.keys(spring).length && { spring }),
  }
  return Object.keys(params).length ? MotionParamsSchema.parse(params) : undefined
}

export function recordingInfo(file: File) {
  return InitUploadRequestSchema.safeParse({
    fileName: file.name, mimeType: file.type, sizeBytes: file.size, mediaType: 'UI_MOTION',
  })
}

// captureApi.stage infers VIDEO for every video MIME. Here the verified upload
// must already be a UI_MOTION recording before /assets can attach the curves.
export async function uploadRecording(file: File, meta: Pick<CreateAssetRequest,
  'title' | 'whySaved' | 'spaceType' | 'licenseType'>, signal: AbortSignal) {
  const info = recordingInfo(file)
  if (!info.success) throw new Error('INVALID_RECORDING')
  const upload = InitUploadResponseSchema.parse(await request('/uploads/init', 'POST', info.data, signal))
  const target = new URL(upload.uploadUrl, location.origin)
  if (target.origin !== location.origin && target.protocol !== 'https:') throw new Error('INVALID_UPLOAD_URL')
  const response = await fetch(target, {
    method: upload.method, headers: upload.headers, body: file, signal, credentials: 'same-origin',
    redirect: 'error', referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error('UPLOAD_FAILED')
  await captureApi.complete(upload.sessionId, meta)
  return upload.sessionId
}
