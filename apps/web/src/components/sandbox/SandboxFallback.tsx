import type { Locale, MotionEntryKind, MotionIdeaSpec, MotionParams } from '@glim/contracts'
import type { ReactNode } from 'react'
import { useOptionalLocale } from '../../i18n/locale.js'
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

const copy = {
  en: {
    status: {
      UNCONFIGURED: 'Read-only · Set SANDBOX_ORIGIN to an isolated site to enable playback.',
      INSECURE_PROTOCOL: 'Read-only · The preview site requires HTTPS.',
      SAME_HOST_PORT_SWAP_FORBIDDEN: 'Read-only · Use a separate site. Changing the port cannot isolate cookies.',
      SAME_SITE_FORBIDDEN: 'Read-only · Configure a separate site for previews.',
      UNAVAILABLE: 'Read-only · The preview site did not respond.',
      REDUCED_MOTION: 'Reduced motion · Start the preview manually.',
      IDLE: 'Preview ready',
    },
    idea: 'Motion idea',
    recording: 'Recorded preview',
    noCode: 'No preview code',
    figureLabel: 'Motion preview',
    sourceLabel: 'Motion source',
    readOnlySource: 'Read-only source',
    duration: 'Duration',
    delay: 'Delay',
    easing: 'Easing',
    spring: 'Spring',
    displacement: 'Displacement',
    trigger: 'Trigger',
    change: 'Change',
    endState: 'End state',
  },
  'zh-CN': {
    status: {
      UNCONFIGURED: '只读模式 · 请配置独立站点的 SANDBOX_ORIGIN 以启用实时预览。',
      INSECURE_PROTOCOL: '只读模式 · 预览站点需要使用 HTTPS。',
      SAME_HOST_PORT_SWAP_FORBIDDEN: '只读模式 · 请使用独立站点，仅切换端口无法隔离 Cookie。',
      SAME_SITE_FORBIDDEN: '只读模式 · 请为预览配置跨站独立域名。',
      UNAVAILABLE: '只读模式 · 预览站点未响应。',
      REDUCED_MOTION: '已减弱动态效果 · 请手动启动预览。',
      IDLE: '预览就绪',
    },
    idea: '动效构想',
    recording: '录屏预览',
    noCode: '暂无预览代码',
    figureLabel: '动效预览',
    sourceLabel: '动效源码',
    readOnlySource: '只读源码',
    duration: '时长',
    delay: '延迟',
    easing: '缓动曲线',
    spring: '弹簧参数',
    displacement: '位移',
    trigger: '触发',
    change: '变化',
    endState: '结束态',
  },
} satisfies Record<Locale, unknown>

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

function Parameters({ params, locale }: { params: MotionParams; locale: Locale }) {
  const c = copy[locale]
  const { durationMs, delayMs, easing, spring, displacement } = params
  const entries: [string, string, boolean][] = []
  if (durationMs != null) entries.push([c.duration, `${durationMs} ms`, false])
  if (delayMs != null) entries.push([c.delay, `${delayMs} ms`, false])
  if (easing) entries.push([c.easing, easing, true])
  if (spring) {
    const values = (['stiffness', 'damping', 'mass'] as const)
      .filter(key => spring[key] != null).map(key => `${key} ${spring[key]}`)
    if (values.length) entries.push([c.spring, values.join(' · '), false])
  }
  if (displacement) entries.push([c.displacement, `x ${displacement.x} · y ${displacement.y}`, false])
  if (!entries.length) return null
  return (
    <dl className="flex flex-wrap gap-2 text-xs">
      {entries.map(([label, value, isEasing]) => (
        <div key={label} className="flex gap-1.5 rounded-md border border-current/15 bg-current/5 px-2 py-1">
          <dt className="opacity-75">{label}</dt>
          <dd className="flex items-center gap-1 font-mono tabular-nums wrap-anywhere">
            {isEasing && <EasingCurve easing={value} />}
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
  const locale = useOptionalLocale()
  const c = copy[locale]
  const label = motionKind === 'IDEA' ? c.idea
    : motionKind === 'RECORDING' ? c.recording
    : !motionCode?.trim() ? c.noCode : c.status[reason]
  return (
    <figure aria-label={c.figureLabel} className="grid min-w-0 gap-3">
      {preview}
      <figcaption className="grid min-w-0 gap-3">
        <p role="status" className="text-sm">{label}</p>
        {motionParams && <Parameters params={motionParams} locale={locale} />}
        {motionIdea && (
          <dl className="idea-storyboard">
            <div className="min-w-0 wrap-anywhere">
              <dt>{c.trigger}</dt>
              <dd>{motionIdea.trigger}</dd>
            </div>
            <span className="idea-arrow" aria-hidden="true">→</span>
            <div className="min-w-0 wrap-anywhere">
              <dt>{c.change}</dt>
              <dd>{motionIdea.change}</dd>
            </div>
            <span className="idea-arrow" aria-hidden="true">→</span>
            <div className="min-w-0 wrap-anywhere">
              <dt>{c.endState}</dt>
              <dd>{motionIdea.endState}</dd>
            </div>
          </dl>
        )}
        {motionCode?.trim() && (
          <details open={reason !== 'IDLE' && reason !== 'REDUCED_MOTION'}>
            <summary className="cursor-pointer text-sm">{c.readOnlySource}</summary>
            <pre role="region" aria-label={c.sourceLabel} tabIndex={0}
              className="mt-2 max-h-64 overflow-auto rounded-lg bg-[#14111b] p-3 text-xs text-zinc-100">
              <code>{motionCode}</code>
            </pre>
          </details>
        )}
      </figcaption>
    </figure>
  )
}
