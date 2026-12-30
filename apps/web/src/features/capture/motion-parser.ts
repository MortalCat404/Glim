import type { MotionParams } from '@glim/contracts'

export interface ExtractedCodeSpecs {
  specPoints: string[]
  askAi: string
  params: Pick<MotionParams, 'durationMs' | 'easing' | 'spring' | 'delayMs'>
}

export function deriveAutoTitle(source: File | string | null): string {
  if (!source) return ''
  if (typeof source !== 'string') {
    return source.name
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .slice(0, 80)
  }
  try {
    const url = new URL(source.trim())
    const seg = url.pathname.split('/').filter(Boolean).pop()
    if (seg) {
      return decodeURIComponent(seg)
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim()
        .slice(0, 80)
    }
    return url.hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function extractSpecsFromCode(code: string): ExtractedCodeSpecs {
  const specPoints: string[] = []
  const params: ExtractedCodeSpecs['params'] = {}

  const stiffness = /\bstiffness\s*:\s*([\d.]+)/.exec(code)?.[1]
  const damping = /\bdamping\s*:\s*([\d.]+)/.exec(code)?.[1]
  const mass = /\bmass\s*:\s*([\d.]+)/.exec(code)?.[1]
  if (stiffness || damping || mass) {
    const spring: NonNullable<MotionParams['spring']> = {}
    const parts: string[] = []
    if (stiffness && Number(stiffness) > 0) { spring.stiffness = Number(stiffness); parts.push(`stiffness ${stiffness}`) }
    if (damping && Number(damping) >= 0) { spring.damping = Number(damping); parts.push(`damping ${damping}`) }
    if (mass && Number(mass) > 0) { spring.mass = Number(mass); parts.push(`mass ${mass}`) }
    if (parts.length) {
      params.spring = spring
      specPoints.push(`Spring: ${parts.join(', ')}`)
    }
  }

  const durationSec = /\bduration\s*:\s*([\d.]+)/.exec(code)?.[1]
  const durationCssMs = /(\d+(?:\.\d+)?)\s*ms\b/.exec(code)?.[1]
  const durationCssS = /(\d+(?:\.\d+)?)s\b/.exec(code)?.[1]
  if (durationSec) {
    const n = Number(durationSec)
    const ms = Math.round(n > 20 ? n : n * 1000)
    if (ms > 0) {
      params.durationMs = ms
      specPoints.push(`Duration: ${ms}ms`)
    }
  } else if (durationCssMs) {
    const ms = Math.round(Number(durationCssMs))
    if (ms > 0) {
      params.durationMs = ms
      specPoints.push(`Duration: ${ms}ms`)
    }
  } else if (durationCssS) {
    const ms = Math.round(Number(durationCssS) * 1000)
    if (ms > 0 && ms <= 60_000) {
      params.durationMs = ms
      specPoints.push(`Duration: ${ms}ms`)
    }
  }

  const delayMatch = /\bdelay\s*:\s*([\d.]+)/.exec(code)?.[1]
  if (delayMatch) {
    const n = Number(delayMatch)
    const ms = Math.round(n > 20 ? n : n * 1000)
    if (ms >= 0) {
      params.delayMs = ms
      specPoints.push(`Delay: ${ms}ms`)
    }
  }

  const bezierArr = /\bease\s*:\s*\[\s*([-+]?[\d.]+)\s*,\s*([-+]?[\d.]+)\s*,\s*([-+]?[\d.]+)\s*,\s*([-+]?[\d.]+)\s*\]/.exec(code)
  const bezierCss = /cubic-bezier\(\s*([-+]?[\d.]+)\s*,\s*([-+]?[\d.]+)\s*,\s*([-+]?[\d.]+)\s*,\s*([-+]?[\d.]+)\s*\)/.exec(code)
  const namedEase = /\bease\s*:\s*['"]([a-zA-Z-]+)['"]/.exec(code)?.[1]
  if (bezierArr) {
    const expr = `cubic-bezier(${bezierArr.slice(1, 5).join(', ')})`
    params.easing = expr
    specPoints.push(`Easing: ${expr}`)
  } else if (bezierCss) {
    const expr = `cubic-bezier(${bezierCss.slice(1, 5).join(', ')})`
    params.easing = expr
    specPoints.push(`Easing: ${expr}`)
  } else if (namedEase) {
    const map: Record<string, string> = {
      easeOut: 'ease-out', easeIn: 'ease-in', easeInOut: 'ease-in-out', linear: 'linear', backOut: 'backOut',
    }
    const normalized = map[namedEase] ?? namedEase
    params.easing = normalized
    specPoints.push(`Easing: ${normalized}`)
  }

  const hoverScale = /whileHover=\{\{[^}]*scale\s*:\s*([\d.]+)/.exec(code)?.[1]
  const tapScale = /whileTap=\{\{[^}]*scale\s*:\s*([\d.]+)/.exec(code)?.[1]
  if (hoverScale || tapScale) {
    const scales = [hoverScale && `hover ${hoverScale}x`, tapScale && `tap ${tapScale}x`].filter(Boolean)
    specPoints.push(`Scale response: ${scales.join(', ')}`)
  }

  if (/\brotate[XY]\b/.test(code)) {
    const rx = /\brotateX\s*:\s*([-+]?[\d.]+)/.exec(code)?.[1]
    const ry = /\brotateY\s*:\s*([-+]?[\d.]+)/.exec(code)?.[1]
    specPoints.push(`3D tilt: ${[rx && `rotateX ${rx}°`, ry && `rotateY ${ry}°`].filter(Boolean).join(', ')}`)
  }

  if (/\brepeat\s*:\s*Infinity\b/.test(code)) {
    specPoints.push('Looping ambient cycle (repeat: Infinity)')
  }

  const summaryParts: string[] = []
  if (params.spring) summaryParts.push(`spring (${Object.entries(params.spring).map(([k, v]) => `${k} ${v}`).join(', ')})`)
  else if (params.durationMs || params.easing) summaryParts.push([params.durationMs && `${params.durationMs}ms`, params.easing].filter(Boolean).join(' '))
  if (hoverScale || tapScale) summaryParts.push('interactive hover/tap scale feedback')
  else if (/\brotate[XY]\b/.test(code)) summaryParts.push('subtle 3D perspective tilt')
  else if (/\brepeat\s*:\s*Infinity\b/.test(code)) summaryParts.push('continuous ambient loop')

  const askAi = summaryParts.length
    ? `Apply ${summaryParts.join(' with ')} while respecting prefers-reduced-motion.`
    : 'Reproduce this UI motion feel using transform/opacity only with reduced-motion fallback.'

  return { specPoints: specPoints.slice(0, 8), askAi, params }
}

export interface CurveEvaluation {
  valid: boolean
  path?: string
  label?: string
}

const NAMED_BEZIER: Record<string, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  backout: [0.34, 1.56, 0.64, 1],
  'back-out': [0.34, 1.56, 0.64, 1],
}

function sampleCubicBezier(x1: number, y1: number, x2: number, y2: number, steps = 24): Array<[number, number]> {
  const pts: Array<[number, number]> = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    const x = 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t
    const y = 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t
    pts.push([x, y])
  }
  return pts
}

function sampleDampedSpring(stiffness: number, damping: number, mass: number, steps = 32): Array<[number, number]> {
  const omega0 = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  const totalT = Math.min(2.4, Math.max(0.5, 4.5 / Math.max(0.2, zeta * omega0)))
  const pts: Array<[number, number]> = []
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps
    const t = frac * totalT
    let y: number
    if (zeta < 1) {
      const wd = omega0 * Math.sqrt(1 - zeta * zeta)
      y = 1 - Math.exp(-zeta * omega0 * t) * (Math.cos(wd * t) + (zeta * omega0 / wd) * Math.sin(wd * t))
    } else {
      y = 1 - Math.exp(-omega0 * t) * (1 + omega0 * t)
    }
    pts.push([frac, y])
  }
  return pts
}

function toSvgPath(points: Array<[number, number]>, width = 76, height = 34, padX = 4, padY = 6): string {
  const plotW = width - padX * 2
  const plotH = height - padY * 2
  return points
    .map(([x, y], idx) => {
      const sx = (padX + x * plotW).toFixed(1)
      const clampedY = Math.max(-0.35, Math.min(1.45, y))
      const sy = (height - padY - clampedY * plotH).toFixed(1)
      return `${idx === 0 ? 'M' : 'L'}${sx} ${sy}`
    })
    .join(' ')
}

export function evaluateEasingCurve(
  expr: string,
  spring?: { stiffness?: number; damping?: number; mass?: number },
): CurveEvaluation {
  const trimmed = expr.trim()
  if (!trimmed) {
    if (spring && (spring.stiffness || spring.damping !== undefined)) {
      const k = spring.stiffness && spring.stiffness > 0 ? spring.stiffness : 300
      const d = spring.damping !== undefined && spring.damping >= 0 ? spring.damping : 20
      const m = spring.mass && spring.mass > 0 ? spring.mass : 1
      return { valid: true, path: toSvgPath(sampleDampedSpring(k, d, m)), label: `spring(${k}, ${d}, ${m})` }
    }
    return { valid: true }
  }

  const lower = trimmed.toLowerCase()
  if (Object.hasOwn(NAMED_BEZIER, lower)) {
    const [x1, y1, x2, y2] = NAMED_BEZIER[lower]!
    return { valid: true, path: toSvgPath(sampleCubicBezier(x1, y1, x2, y2)), label: trimmed }
  }

  const bezier = /^cubic-bezier\(\s*([^()]+)\s*\)$/i.exec(trimmed)
  if (bezier) {
    const parts = bezier[1]!.split(',').map(s => s.trim())
    if (parts.length !== 4 || !parts.every(n => /^[-+]?(?:\d*\.)?\d+$/.test(n))) return { valid: false }
    const nums = parts.map(Number)
    if (!nums.every((n, i) => Number.isFinite(n) && (i % 2 === 1 || (n >= 0 && n <= 1)))) return { valid: false }
    return { valid: true, path: toSvgPath(sampleCubicBezier(nums[0]!, nums[1]!, nums[2]!, nums[3]!)), label: trimmed }
  }

  const springFn = /^spring\(\s*([^()]+)\s*\)$/i.exec(trimmed)
  if (springFn) {
    const parts = springFn[1]!.split(',').map(s => Number(s.trim()))
    if (parts.length < 2 || parts.length > 3 || !parts.every(Number.isFinite)) return { valid: false }
    const [k, d, m = 1] = parts
    if (!(k! > 0) || !(d! >= 0) || !(m > 0)) return { valid: false }
    return { valid: true, path: toSvgPath(sampleDampedSpring(k!, d!, m)), label: trimmed }
  }

  return { valid: false }
}
