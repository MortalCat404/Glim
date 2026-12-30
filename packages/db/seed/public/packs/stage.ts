import { MOTION_PROMPT, retiredTechniqueFor, seedId, techniqueFor } from '../catalog.js'
import { SEED_ASSET_SPECS } from './specs.js'

export function seedSpecMotionParams(code: string) {
  const spec = SEED_ASSET_SPECS[code]
  if (!spec) return {}
  return {
    ...(spec.easing ? { easing: spec.easing } : {}),
    ...(spec.spring ? { spring: spec.spring } : {}),
    ...(spec.displacement ? { displacement: spec.displacement } : {}),
    specPoints: [...spec.specPoints],
    askAi: spec.askAi,
  }
}

export type PackStageFit = 'native' | 'bleed' | 'photo-bleed' | 'matte' | 'frame'

export interface PackDemoSpec {
  assetNumber: number
  techniqueNumber?: number | null
  techniqueNumbers?: readonly number[]
  retiredTechniqueNumber?: number
  primaryDemo?: boolean
  motionPromptId: string
  upstreamId: string
  pack: string
  title: string
  whySaved: string
  useTag: string
  accent: string
  width: number
  height: number
  cycleSec: number
  startU?: number
  stillU?: number
  fit: PackStageFit
  matteBg?: string
  surfaceTone: 'dark' | 'light'
  kitCode: string
  elementCode: string
  cellIndex: number
  isFeatured?: boolean
  featuredRank?: number | null
}

export interface ArtStyleDemoSpec {
  assetNumber: number
  techniqueNumber: number
  motionPromptId: string
  upstreamId: string
  title: string
  whySaved: string
  accent: string
  badgeLabel: string
  baseB64: string
  styleB64: string
}

export interface SeedMotionDemo {
  id: string
  code: string
  techniqueCodes: string[]
  retiredTechniqueCode?: string
  primaryDemo: boolean
  title: string
  whySaved: string
  mediaType: 'UI_MOTION'
  motionKind: 'CODE'
  motionParams: {
    durationMs: number
    delayMs?: number
    easing?: string
    spring?: { stiffness?: number; damping?: number; mass?: number }
    displacement?: { x: number; y: number }
    specPoints?: string[]
    askAi?: string
    extra: Record<string, string | boolean>
  }
  motionCode: string
  licenseType: 'COMMERCIAL' | 'INTERNAL_ORIGINAL'
  licenseInfo: string
  sourceUrl: string | null
  useTags: string[]
  styleTags: string[]
  dominantColors: string[]
  isFeatured: boolean
  featuredRank: number | null
}

function escapeJsString(value: string) {
  return JSON.stringify(value)
}

// Emit a self-contained loop for each snippet. Only resize events read layout,
// and pause/reduced-motion updates still paint once without scheduling a tick.
export function canvasPlayback({ start = 0, onResize = '', setup = '', cleanup = '' } = {}) {
  return `    const root = document.documentElement
    const red = matchMedia('(prefers-reduced-motion:reduce)')
    const START = ${start}
    let frame = 0, last = 0, next = 0, elapsed = START, cssW = 0, cssH = 0, dpr = 1
    function resize() {
      const w = Math.max(1, Math.round(el.clientWidth || window.innerWidth || 640))
      const h = Math.max(1, Math.round(el.clientHeight || window.innerHeight || 360))
      const ratio = Math.min(window.devicePixelRatio || 1, w <= 420 ? 1.5 : 2)
      if (cssW === w && cssH === h && dpr === ratio && el.width && el.height) return false
      cssW = w
      cssH = h
      dpr = ratio
      el.width = Math.max(1, Math.round(cssW * dpr))
      el.height = Math.max(1, Math.round(cssH * dpr))
${onResize}
      return true
    }
    function draw(now: number) {
      if (!el.width || !el.height) resize()
      const still = red.matches || root.dataset.reducedMotion === 'true'
      const paused = root.dataset.paused === 'true' || document.hidden
      if (!still && !paused) {
        if (cssW <= 420) {
          const interval = 1000 / 30
          if (now + 0.5 < next) {
            frame = requestAnimationFrame(draw)
            return
          }
          next = (now - next >= interval ? now : next) + interval
        }
        if (last && now > last) elapsed += Math.min(64, now - last) / 1000
        last = now
      }
      paint(still, paused)
      if (!still && !paused) frame = requestAnimationFrame(draw)
    }
    const sync = () => {
      cancelAnimationFrame(frame)
      last = next = 0
      draw(performance.now())
    }
    const measure = () => { if (resize()) sync() }
    const obs = new MutationObserver(sync)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    const ac = new AbortController()
    const sg = { signal: ac.signal }
    obs.observe(root, { attributes: true, attributeFilter: ['data-paused', 'data-reduced-motion', 'data-theme'] })
    ro?.observe(el)
    red.addEventListener('change', sync, sg)
    document.addEventListener('visibilitychange', sync, sg)
    window.addEventListener('resize', measure, sg)
${setup}
    measure()
    return () => {
      cancelAnimationFrame(frame)
      obs.disconnect()
      ro?.disconnect()
      ac.abort()
${cleanup}
    }`
}

export function buildPackDemo(spec: PackDemoSpec): SeedMotionDemo {
  const code = `A-${spec.assetNumber}`
  const numbers = spec.techniqueNumbers ?? (spec.techniqueNumber != null ? [spec.techniqueNumber] : [])
  const attached = numbers.map(n => techniqueFor(`T-${n}`))
  const retired = spec.retiredTechniqueNumber != null ? retiredTechniqueFor(`T-${spec.retiredTechniqueNumber}`) : undefined
  const meta = retired ?? attached[0]
  const header = `Motion Prompt ${spec.upstreamId} · MIT License — ${MOTION_PROMPT.copyright}`
  const stillU = spec.stillU ?? Number((spec.cycleSec * 0.44).toFixed(2))
  const isDark = spec.surfaceTone === 'dark'
  const titleAttr = escapeJsString(spec.title)
  const matteBg = spec.matteBg ?? (isDark ? '#111526' : '#f5f4f1')
  const fallbackBg = escapeJsString(matteBg)

  const renderSetup = spec.fit === 'native'
    ? ''
    : `    const stageCv = document.createElement('canvas')
    const sk = stageCv.getContext('2d')!
${spec.fit === 'bleed' ? `    let topCol: string, botCol: string
    const edgeColor = (y: number) => {
      const width = stageCv.width
      const row = sk.getImageData(0, y, width, 1).data
      const samples = [2, 16, width - 20, width - 4].map(x => row.subarray(4 * x, 4 * x + 3))
      // Pick sample closest to the others (robust against scrollbars or edge details).
      let best = samples[0]!, bestScore = Infinity
      for (const a of samples) {
        let score = 0
        for (const b of samples) score += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
        if (score < bestScore) { bestScore = score; best = a }
      }
      return 'rgb(' + best[0] + ',' + best[1] + ',' + best[2] + ')'
    }` : ''}`

  const bleed = spec.fit === 'matte'
    ? `      c.fillStyle = ${fallbackBg}
      c.fillRect(0, 0, cssW, cssH)`
    : spec.fit === 'photo-bleed'
      ? `      c.fillStyle = ${fallbackBg}
      c.fillRect(0, 0, cssW, cssH)
      if (oy > 0.5) {
        c.drawImage(stageCv, 0, 0, SW, 2, ox, 0, dw, Math.ceil(oy) + 1)
        c.drawImage(stageCv, 0, SH - 2, SW, 2, ox, Math.floor(oy + dh) - 1, dw, cssH - Math.floor(oy + dh) + 1)
      }
      if (ox > 0.5) {
        c.drawImage(stageCv, 0, 0, 2, SH, 0, oy, Math.ceil(ox) + 1, dh)
        c.drawImage(stageCv, SW - 2, 0, 2, SH, Math.floor(ox + dw) - 1, oy, cssW - Math.floor(ox + dw) + 1, dh)
      }`
      : `      topCol ??= edgeColor(1)
      botCol ??= edgeColor(SH - 2)
      c.fillStyle = topCol
      c.fillRect(0, 0, cssW, Math.ceil(cssH / 2) + 1)
      c.fillStyle = botCol
      c.fillRect(0, Math.floor(cssH / 2), cssW, cssH - Math.floor(cssH / 2))`

  const renderBody = spec.fit === 'native'
    ? `      const vw = ${spec.width}
      const vh = Math.max(160, Math.round(vw * cssH / cssW))
      const sx = cssW / vw, sy = cssH / vh
      c.save()
      c.setTransform(dpr * sx, 0, 0, dpr * sy, 0, 0)
      drawCell(c, vw, vh, u)
      c.restore()`
    : spec.fit === 'frame'
      ? `      const SW = stageCv.width, SH = stageCv.height
      sk.save()
      sk.setTransform(SW / ${spec.width}, 0, 0, SH / ${spec.height}, 0, 0)
      sk.clearRect(0, 0, ${spec.width}, ${spec.height})
      drawCell(sk, ${spec.width}, ${spec.height}, u)
      sk.restore()
      const pad = cssW <= 360 ? 6 : 10
      const fit = Math.min((cssW - pad * 2) / ${spec.width}, (cssH - pad * 2) / ${spec.height})
      const dw = ${spec.width} * fit, dh = ${spec.height} * fit
      const ox = (cssW - dw) / 2, oy = (cssH - dh) / 2
      const rad = Math.max(6, Math.round(fit * 9))
      c.save()
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = 'high'
      c.fillStyle = ${fallbackBg}
      c.fillRect(0, 0, cssW, cssH)
      c.save()
      c.shadowColor = 'rgba(17,21,38,0.10)'
      c.shadowBlur = 16
      c.shadowOffsetY = 5
      c.fillStyle = '#ffffff'
      c.beginPath()
      c.roundRect(ox, oy, dw, dh, rad)
      c.fill()
      c.restore()
      c.save()
      c.beginPath()
      c.roundRect(ox, oy, dw, dh, rad)
      c.clip()
      c.drawImage(stageCv, ox, oy, dw, dh)
      c.restore()
      c.strokeStyle = 'rgba(17,21,38,0.11)'
      c.lineWidth = 1
      c.beginPath()
      c.roundRect(ox + 0.5, oy + 0.5, dw - 1, dh - 1, rad)
      c.stroke()
      c.restore()`
      : `      const SW = stageCv.width, SH = stageCv.height
      sk.save()
      sk.setTransform(SW / ${spec.width}, 0, 0, SH / ${spec.height}, 0, 0)
      sk.clearRect(0, 0, ${spec.width}, ${spec.height})
      drawCell(sk, ${spec.width}, ${spec.height}, u)
      sk.restore()
      const fit = Math.min(cssW / ${spec.width}, cssH / ${spec.height})
      const dw = ${spec.width} * fit, dh = ${spec.height} * fit
      const ox = (cssW - dw) / 2, oy = (cssH - dh) / 2
      c.save()
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = 'high'
${bleed}
      c.drawImage(stageCv, ox, oy, dw, dh)
      c.restore()`

  const motionCode = `// ${header}
import { useEffect, useRef } from 'react'
export default function Demo() {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const c = el.getContext('2d')
    if (!c) return
${renderSetup}
    const drawCell = (() => {
${spec.kitCode}
${spec.elementCode}
      return CELLS[${spec.cellIndex}]!
    })()
    const CYC = ${spec.cycleSec}
    const STILL = ${stillU}
    function paint(still: boolean, paused: boolean) {
      const u = still || (paused && elapsed === START) ? STILL : (elapsed % CYC)
${renderBody}
    }
${canvasPlayback({
    start: spec.startU ?? (spec.pack === 'diagram' ? 0.55 : 0),
    onResize: spec.fit === 'native' ? '' : `      const scale = cssW <= 420 ? dpr : 2
      stageCv.width = Math.round(${spec.width} * scale)
      stageCv.height = Math.round(${spec.height} * scale)`,
  })}
  }, [])
  return <canvas ref={ref} aria-label={${titleAttr}} style={{ display: 'block', width: '100vw', height: '100dvh', background: ${fallbackBg} }} />
}`

  const useTags = [...new Set([spec.useTag, ...(meta ? [meta.domainSlug] : [])])]
  const styleTags = [...new Set([isDark ? 'studio' : 'specimen', ...(meta?.rhythmTags ?? [])])]
  return {
    id: seedId(code),
    code,
    techniqueCodes: attached.map(item => item.code),
    ...(retired ? { retiredTechniqueCode: retired.code } : {}),
    primaryDemo: spec.primaryDemo ?? (retired === undefined && attached.length === 1),
    title: spec.title,
    whySaved: spec.whySaved,
    mediaType: 'UI_MOTION',
    motionKind: 'CODE',
    motionParams: {
      durationMs: Math.round(spec.cycleSec * 1000),
      ...seedSpecMotionParams(code),
      extra: {
        loop: true,
        replay: 'click',
        pack: spec.pack,
        motionPromptId: spec.motionPromptId,
      },
    },
    motionCode,
    licenseType: 'COMMERCIAL',
    licenseInfo: `${header}. Interactive React/Canvas adaptation by Glim contributors. See NOTICE.`,
    sourceUrl: MOTION_PROMPT.url,
    useTags,
    styleTags,
    dominantColors: isDark ? [matteBg, '#272947', spec.accent] : ['#f5f4f1', '#111526', spec.accent],
    isFeatured: spec.isFeatured ?? false,
    featuredRank: spec.featuredRank ?? null,
  }
}

export function buildArtStyleDemo(spec: ArtStyleDemoSpec): SeedMotionDemo {
  const code = `A-${spec.assetNumber}`
  const item = techniqueFor(`T-${spec.techniqueNumber}`)
  const header = `Motion Prompt ${spec.upstreamId} · MIT License — ${MOTION_PROMPT.copyright}`
  const label = escapeJsString(spec.badgeLabel)
  const titleAttr = escapeJsString(spec.title)
  const accent = escapeJsString(spec.accent)
  const baseUri = escapeJsString(`data:image/webp;base64,${spec.baseB64}`)
  const styleUri = escapeJsString(`data:image/webp;base64,${spec.styleB64}`)

  const motionCode = `// ${header}
import { useEffect, useRef } from 'react'
export default function Demo() {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const c = el.getContext('2d')
    if (!c) return
    const CYC = 4.7
    const SAFE_W = 636, SAFE_H = 416
    const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
    const lerp = (a: number, b: number, x: number) => a + (b - a) * x
    const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
    const eIO = (x: number) => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
    const baseImg = new Image()
    const styleImg = new Image()
    const ready = (im: HTMLImageElement) => im.complete && im.naturalWidth > 0
    // Build an ultra-soft ambient cover canvas + vertically feathered plate once per image (zero CSS filter).
    const ambCache = new Map<HTMLImageElement, HTMLCanvasElement>()
    const softCache = new Map<HTMLImageElement, HTMLCanvasElement>()
    function getAmbient(im: HTMLImageElement) {
      const saved = ambCache.get(im)
      if (saved) return saved
      const m = document.createElement('canvas')
      m.width = 24
      m.height = 14
      const mk = m.getContext('2d')!
      mk.imageSmoothingEnabled = true
      mk.imageSmoothingQuality = 'high'
      mk.drawImage(im, 0, 0, m.width, m.height)
      const s = document.createElement('canvas')
      s.width = 12
      s.height = 7
      const sk = s.getContext('2d')!
      sk.imageSmoothingEnabled = true
      sk.imageSmoothingQuality = 'high'
      sk.drawImage(m, 0, 0, s.width, s.height)
      ambCache.set(im, s)
      return s
    }
    function getFeathered(im: HTMLImageElement) {
      const saved = softCache.get(im)
      if (saved) return saved
      const cv = document.createElement('canvas')
      cv.width = im.naturalWidth
      cv.height = im.naturalHeight
      const ctx = cv.getContext('2d')!
      ctx.drawImage(im, 0, 0)
      ctx.globalCompositeOperation = 'destination-in'
      const g = ctx.createLinearGradient(0, 0, 0, cv.height)
      g.addColorStop(0, 'rgba(0,0,0,0)')
      g.addColorStop(0.075, 'rgba(0,0,0,1)')
      g.addColorStop(0.925, 'rgba(0,0,0,1)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, cv.width, cv.height)
      ctx.globalCompositeOperation = 'source-over'
      softCache.set(im, cv)
      return cv
    }
    function paintPlate(im: HTMLImageElement, alpha: number, zoom: number) {
      const iw = im.naturalWidth, ih = im.naturalHeight
      // Keep the central subject (house + tree + sun in 736x416) unclipped while filling full viewport.
      const baseScale = Math.max(cssW / iw, Math.min(cssW / SAFE_W, cssH / SAFE_H))
      const sc = baseScale * zoom
      const dw = iw * sc, dh = ih * sc
      const dx = (cssW - dw) / 2, dy = (cssH - dh) / 2
      c.save()
      c.globalAlpha = alpha
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = 'high'
      if (dy > 0.5) {
        const amb = getAmbient(im)
        const as = Math.max(cssW / amb.width, cssH / amb.height) * zoom
        const aw = amb.width * as, ah = amb.height * as
        c.drawImage(amb, (cssW - aw) / 2, (cssH - ah) / 2, aw, ah)
        c.drawImage(getFeathered(im), dx, dy, dw, dh)
      } else {
        c.drawImage(im, dx, dy, dw, dh)
      }
      c.restore()
    }
    function pencilTag(alpha: number) {
      if (alpha <= 0.01) return
      const s = Math.max(0.85, Math.min(1.15, cssW / 539))
      const rx = 14 * s, ry = 12 * s, rw = 36 * s, rh = 30 * s
      c.save()
      c.globalAlpha = alpha
      c.fillStyle = 'rgba(255,255,255,0.88)'
      c.beginPath()
      c.roundRect(rx, ry, rw, rh, 8 * s)
      c.fill()
      c.translate(rx + rw / 2, ry + rh / 2)
      c.rotate(-Math.PI / 4)
      c.strokeStyle = '#3A3A3E'
      c.lineWidth = 2 * s
      c.lineJoin = 'round'
      c.lineCap = 'round'
      c.beginPath()
      c.roundRect(-8 * s, -3 * s, 13 * s, 6 * s, 1.5 * s)
      c.moveTo(5 * s, -3 * s)
      c.lineTo(10 * s, 0)
      c.lineTo(5 * s, 3 * s)
      c.stroke()
      c.restore()
    }
    function paint(still: boolean, paused: boolean) {
      const u = still || (paused && !elapsed) ? 2.2 : (elapsed % CYC)
      const wp = still ? 0.84 : eIO(seg(u, 0.5, 1.35))
      const back = still ? 0 : eIO(seg(u, 4.0, 4.5))
      const zoom = still ? 1.02 : 1 + 0.045 * eIO(seg(u, 0.5, 4.0)) * (1 - back)
      c.save()
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (ready(baseImg) && ready(styleImg)) {
        c.fillStyle = '#ffffff'
        c.fillRect(0, 0, cssW, cssH)
        paintPlate(baseImg, 0.5, zoom)
        if (wp > 0 && back < 1) {
          const tilt = cssW * 0.11
          const x = lerp(-tilt - 8, cssW + 8, wp)
          c.save()
          c.beginPath()
          c.moveTo(-10, -10)
          c.lineTo(x + tilt, -10)
          c.lineTo(x, cssH + 10)
          c.lineTo(-10, cssH + 10)
          c.closePath()
          c.clip()
          paintPlate(styleImg, 1 - back, zoom)
          c.restore()
          if (wp > 0.01 && wp < 0.99) {
            c.strokeStyle = 'rgba(255,255,255,0.95)'
            c.lineWidth = 4
            c.beginPath()
            c.moveTo(x + tilt, -6)
            c.lineTo(x, cssH + 6)
            c.stroke()
          }
        }
        if (!still) {
          const pa = 1 - seg(u, 0.5, 0.72) + seg(u, 4.12, 4.45)
          pencilTag(clamp(pa))
        }
      } else {
        const g = c.createLinearGradient(0, 0, cssW, cssH)
        g.addColorStop(0, '#f4f3ef')
        g.addColorStop(1, ${accent})
        c.fillStyle = g
        c.fillRect(0, 0, cssW, cssH)
        c.fillStyle = '#111526'
        c.font = '700 ' + Math.round(Math.min(cssW, cssH) * 0.08) + 'px system-ui,sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(${label}, cssW / 2, cssH / 2)
      }
      c.restore()
    }
${canvasPlayback({
    setup: `    baseImg.onload = sync
    styleImg.onload = sync
    baseImg.src = ${baseUri}
    styleImg.src = ${styleUri}`,
    cleanup: '      baseImg.onload = styleImg.onload = null',
  })}
  }, [])
  return <canvas ref={ref} aria-label={${titleAttr}} style={{ display: 'block', width: '100vw', height: '100dvh', background: '#f5f4f1' }} />
}`

  return {
    id: seedId(code),
    code,
    techniqueCodes: [item.code],
    primaryDemo: true,
    title: spec.title,
    whySaved: spec.whySaved,
    mediaType: 'UI_MOTION',
    motionKind: 'CODE',
    motionParams: {
      durationMs: 4700,
      ...seedSpecMotionParams(code),
      extra: {
        loop: true,
        replay: 'click',
        pack: 'artstyle',
        motionPromptId: spec.motionPromptId,
      },
    },
    motionCode,
    licenseType: 'COMMERCIAL',
    licenseInfo: `${header}. Interactive WebP comparator adaptation by Glim contributors. See NOTICE.`,
    sourceUrl: MOTION_PROMPT.url,
    useTags: [...new Set(['art_style', item.domainSlug])],
    styleTags: ['specimen', ...item.rhythmTags],
    dominantColors: ['#f5f4f1', '#111526', spec.accent],
    isFeatured: false,
    featuredRank: null,
  }
}
