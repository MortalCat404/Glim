import type { MotionEntryKind, MotionIdeaSpec, MotionParams } from '@glim/contracts'
import type { ReactNode } from 'react'
import type { SandboxDisabledReason } from './sandbox-config.js'

export interface MotionPreview {
  motionKind: MotionEntryKind
  motionCode?: string | null
  motionParams?: MotionParams | null
  motionIdea?: MotionIdeaSpec | null
  /** Host-rendered recording or poster. Never sent through the bridge. */
  preview?: ReactNode
}

export interface SandboxFallbackProps extends MotionPreview {
  reason?: SandboxDisabledReason | 'IDLE' | 'REDUCED_MOTION' | 'UNAVAILABLE'
}

const status = {
  UNCONFIGURED: 'Read-only · Set SANDBOX_ORIGIN to an isolated site to enable playback.',
  INSECURE_PROTOCOL: 'Read-only · The preview site requires HTTPS.',
  SAME_HOST_PORT_SWAP_FORBIDDEN: 'Read-only · Use a separate site. Changing the port cannot isolate cookies.',
  SAME_SITE_FORBIDDEN: 'Read-only · Configure a separate site for previews.',
  UNAVAILABLE: 'Read-only · The preview site did not respond.',
  REDUCED_MOTION: 'Reduced motion · Start the preview manually.',
  IDLE: 'Preview ready',
}

const easingPoints = new Map([
  ['linear', [0, 0, 1, 1]],
  ['ease', [0.25, 0.1, 0.25, 1]],
  ['ease-in', [0.42, 0, 1, 1]],
  ['ease-out', [0, 0, 0.58, 1]],
  ['ease-in-out', [0.42, 0, 0.58, 1]],
])

function EasingCurve({ easing }: { easing: string }) {
  const name = easing.trim().toLowerCase()
  const custom = /^cubic-bezier\(([^()]*)\)$/.exec(name)?.[1]?.split(',')
  const points = easingPoints.get(name) ?? (custom?.every(n => n.trim()) ? custom.map(Number) : [])
  if (points.length !== 4 || !points.every(Number.isFinite)) return null
  const [x1, y1, x2, y2] = points as [number, number, number, number]
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) return null
  return (
    <svg aria-hidden="true" width="32" height="16" viewBox="-1 -1 34 18" fill="none" stroke="currentColor">
      <path opacity="0.3" d="M0 0V16H32" />
      <path strokeWidth="1.5" d={`M0 16C${32 * x1} ${16 * (1 - y1)} ${32 * x2} ${16 * (1 - y2)} 32 0`} />
    </svg>
  )
}

function Parameters({ params }: { params: MotionParams }) {
  const { durationMs, delayMs, easing, spring, displacement } = params
  const entries: [string, string][] = []
  if (durationMs != null) entries.push(['Duration', `${durationMs} ms`])
  if (delayMs != null) entries.push(['Delay', `${delayMs} ms`])
  if (easing) entries.push(['Easing', easing])
  if (spring) {
    const values = (['stiffness', 'damping', 'mass'] as const)
      .filter(key => spring[key] != null).map(key => `${key} ${spring[key]}`)
    if (values.length) entries.push(['Spring', values.join(' · ')])
  }
  if (displacement) entries.push(['Displacement', `x ${displacement.x} · y ${displacement.y}`])
  if (!entries.length) return null
  return (
    <dl className="flex flex-wrap gap-2 text-xs">
      {entries.map(([label, value]) => (
        <div key={label} className="flex gap-1.5 rounded-md border border-current/15 bg-current/5 px-2 py-1">
          <dt className="opacity-75">{label}</dt>
          <dd className="flex items-center gap-1 font-mono tabular-nums wrap-anywhere">
            {label === 'Easing' && <EasingCurve easing={value} />}
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function SandboxFallback({
  motionKind, motionCode, motionParams, motionIdea, preview, reason = 'UNCONFIGURED',
}: SandboxFallbackProps) {
  const label = motionKind === 'IDEA' ? 'Motion idea'
    : motionKind === 'RECORDING' ? 'Recorded preview'
    : !motionCode?.trim() ? 'No preview code' : status[reason]
  return (
    <figure aria-label="Motion preview" className="grid min-w-0 gap-3">
      {preview}
      <figcaption className="grid min-w-0 gap-3">
        <p role="status" className="text-sm">{label}</p>
        {motionParams && <Parameters params={motionParams} />}
        {motionIdea && (
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            {(['trigger', 'change', 'endState'] as const).map((key, index) => (
              <div key={key} className="min-w-0 wrap-anywhere">
                <dt className="text-xs opacity-75">{['Trigger', 'Change', 'End state'][index]}</dt>
                <dd>{motionIdea[key]}</dd>
              </div>
            ))}
          </dl>
        )}
        {motionCode?.trim() && (
          <details open={reason !== 'IDLE' && reason !== 'REDUCED_MOTION'}>
            <summary className="cursor-pointer text-sm">Read-only source</summary>
            <pre role="region" aria-label="Motion source" tabIndex={0}
              className="mt-2 max-h-64 overflow-auto rounded-lg bg-[#14111b] p-3 text-xs text-zinc-100">
              <code>{motionCode}</code>
            </pre>
          </details>
        )}
      </figcaption>
    </figure>
  )
}
