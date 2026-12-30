import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type PointerEvent,
} from 'react'
import { GLIM_BOOKMARK_BODY_PATH, GLIM_BOOKMARK_FLAP_PATH } from './BrandLockup.js'
import './glim-actions.css'

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v))
}

function isReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function stepSpring1(
  x: number,
  v: number,
  target: number,
  damping: number,
  response: number,
  dt: number,
): [number, number] {
  const w = (2 * Math.PI) / response
  const a = -w * w * (x - target) - 2 * damping * w * v
  const nv = v + a * dt
  return [x + nv * dt, nv]
}

/** Standard bookmark outline with catch halo ring for Sidebar / Rail / Save Popover header. */
export function FavCollectionIcon({ hasSaved = false }: { hasSaved?: boolean }) {
  return (
    <svg
      className={hasSaved ? 'sb-fav-ico has-saved' : 'sb-fav-ico'}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle className="pill-ring" cx="12" cy="12" r="9.5" />
      <path d="M6.2 4.8 C6.2 3.8 7 3 8 3 H16 C17 3 17.8 3.8 17.8 4.8 V20.4 L12 16.7 L6.2 20.4 Z" />
    </svg>
  )
}

function findFavSparkTarget(): HTMLElement | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null
  const links = document.querySelectorAll<HTMLElement>('[data-glim-fav-link="true"]')
  for (const link of links) {
    const ico = link.querySelector<HTMLElement>('.sb-fav-ico')
    if (!ico) continue
    const sidebar = link.closest<HTMLElement>('.sidebar')
    if (sidebar) {
      const sr = sidebar.getBoundingClientRect()
      if (sr.width <= 0 || sr.right <= 8) continue
    }
    const tr = ico.getBoundingClientRect()
    if (tr.width > 0 && tr.height > 0 && tr.right > 0 && tr.top >= 0 && tr.bottom <= window.innerHeight) {
      return ico
    }
  }
  return null
}

/** Pulses the sidebar/rail "我的收藏" icon & bumps its numeric counter on landing. */
export function triggerFavSidebarCatch() {
  if (typeof document === 'undefined' || isReducedMotion()) return
  const links = document.querySelectorAll<HTMLElement>('[data-glim-fav-link="true"]')
  for (const link of links) {
    link.classList.remove('sb-catch')
    void link.offsetWidth
    link.classList.add('sb-catch')
    setTimeout(() => link.classList.remove('sb-catch'), 420)
    const cnt = link.querySelector<HTMLElement>('[data-glim-fav-count="true"]')
    if (cnt) {
      cnt.classList.remove('sb-cnt-tick')
      void cnt.offsetWidth
      cnt.classList.add('sb-cnt-tick')
      setTimeout(() => cnt.classList.remove('sb-cnt-tick'), 240)
    }
  }
}

/** Launches the WAAPI GPU-only flying orange square (#F2B476) into Sidebar/Rail "我的收藏". */
export function launchGlimSpark(anchor: HTMLElement | null | undefined, onLand?: () => void) {
  if (
    !anchor ||
    !anchor.isConnected ||
    isReducedMotion() ||
    typeof document === 'undefined' ||
    typeof Element === 'undefined' ||
    typeof Element.prototype.animate !== 'function'
  ) {
    onLand?.()
    return
  }
  const target = findFavSparkTarget()
  if (!target) {
    onLand?.()
    return
  }
  const src = anchor.querySelector<HTMLElement>('.glim-bm') ?? anchor
  const sr = src.getBoundingClientRect()
  const tr = target.getBoundingClientRect()
  if (!sr.width || !sr.height || !tr.width) {
    onLand?.()
    return
  }
  const x0 = sr.left + sr.width * 0.74 - 4.5
  const y0 = sr.top + sr.height * 0.24 - 4.5
  const x1 = tr.left + tr.width * 0.5 - 4.5
  const y1 = tr.top + tr.height * 0.48 - 4.5
  if (Math.hypot(x1 - x0, y1 - y0) < 28) {
    onLand?.()
    return
  }
  const mx = (x0 + x1) * 0.5
  const my = Math.min(y0, y1) - Math.max(44, Math.min(92, Math.abs(x1 - x0) * 0.16))
  const sq = document.createElement('div')
  sq.className = 'glim-spark-fly'
  document.body.appendChild(sq)
  let landed = false
  const finish = () => {
    if (landed) return
    landed = true
    sq.remove()
    onLand?.()
  }
  const anim = sq.animate(
    [
      { transform: `translate3d(${x0.toFixed(1)}px,${y0.toFixed(1)}px,0) scale(1.18) rotate(0deg)`, opacity: 1 },
      { transform: `translate3d(${mx.toFixed(1)}px,${my.toFixed(1)}px,0) scale(1.04) rotate(22deg)`, opacity: 1, offset: 0.46 },
      { transform: `translate3d(${x1.toFixed(1)}px,${y1.toFixed(1)}px,0) scale(0.86) rotate(0deg)`, opacity: 0.94 },
    ],
    { duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
  )
  anim.onfinish = finish
  anim.oncancel = finish
}

interface SpringEngine {
  pressDown: () => void
  setCancelled: (outside: boolean) => void
  release: (aborted: boolean) => boolean
  to: (nextSaved: boolean, opt?: { elastic?: boolean; pop?: boolean; instant?: boolean }) => void
  stop: () => void
}

function createBookmarkSpring(el: HTMLElement, initialSaved: boolean): SpringEngine {
  const ringEl = el.querySelector<HTMLElement>('.glim-bm-ring')
  const icoEl = el.querySelector<SVGSVGElement>('.glim-bm')
  const plainEl = el.querySelector<SVGPathElement>('.bm-plain')
  const bodyEl = el.querySelector<SVGPathElement>('.bm-bird-body')
  const headEl = el.querySelector<SVGPathElement>('.bm-bird-head')
  const sparkEl = el.querySelector<SVGRectElement>('.bm-spark-flash')

  let saved = initialSaved
  let pressing = false
  let cancelled = false
  let sc = 1
  let vsc = 0
  let tSc = 1
  let dSc = 1.0
  let rSc = 0.24
  let ang = saved ? 0 : -22
  let vang = 0
  let tAng = ang
  let dAng = 1.0
  let rAng = 0.3
  let fl = saved ? 1 : 0
  let vfl = 0
  let tFl = fl
  let dFl = 1.0
  let rFl = 0.28
  let raf = 0
  let lastT = 0

  function stop() {
    if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }

  function paint() {
    if (!el.isConnected) {
      stop()
      return
    }
    const f = clamp(fl, 0, 1)
    const insetBottom = ((1 - f) * 100).toFixed(2)
    const headProg = clamp((f - 0.14) / 0.86, 0, 1)
    const headScale = (0.88 + headProg * 0.12).toFixed(3)
    const headTy = ((1 - headProg) * 18).toFixed(1)

    el.style.transform = !pressing && Math.abs(sc - 1) < 0.0005 ? '' : `scale(${sc.toFixed(4)})`
    const recoilLift = Math.sin(f * Math.PI) * -1.4
    const pressDip = pressing && !cancelled ? 1.6 : 0
    const liftNum = recoilLift + pressDip
    if (icoEl) icoEl.style.transform = Math.abs(liftNum) < 0.01 ? '' : `translate3d(0,${liftNum.toFixed(2)}px,0)`

    const plainOp = 1 - clamp(f * 1.4, 0, 1)
    if (plainEl) {
      plainEl.style.opacity = plainOp.toFixed(3)
      plainEl.style.transform = f > 0.005 ? `scale(${(1 - f * 0.08).toFixed(3)})` : ''
    }
    if (bodyEl) {
      bodyEl.style.clipPath = `inset(0 0 ${insetBottom}% 0)`
      bodyEl.style.opacity = f > 0.01 ? '1' : '0'
    }
    if (headEl) {
      headEl.style.opacity = headProg.toFixed(3)
      headEl.style.transform = `rotate(${ang.toFixed(2)}deg) translate(0px,${headTy}px) scale(${headScale})`
    }
  }

  function step(now: number) {
    if (!el.isConnected) {
      stop()
      return
    }
    const dt = Math.min(0.032, (now - lastT) / 1000 || 0.016)
    lastT = now
    ;[sc, vsc] = stepSpring1(sc, vsc, tSc, dSc, rSc, dt)
    ;[ang, vang] = stepSpring1(ang, vang, tAng, dAng, rAng, dt)
    ;[fl, vfl] = stepSpring1(fl, vfl, tFl, dFl, rFl, dt)
    paint()
    const settled =
      Math.abs(sc - tSc) < 0.0008 &&
      Math.abs(vsc) < 0.01 &&
      Math.abs(ang - tAng) < 0.08 &&
      Math.abs(vang) < 0.6 &&
      Math.abs(fl - tFl) < 0.004 &&
      Math.abs(vfl) < 0.03
    if (settled) {
      sc = tSc
      vsc = 0
      ang = tAng
      vang = 0
      fl = tFl
      vfl = 0
      paint()
      raf = 0
      return
    }
    raf = requestAnimationFrame(step)
  }

  function wake() {
    if (isReducedMotion()) {
      stop()
      sc = tSc
      vsc = 0
      ang = tAng
      vang = 0
      fl = tFl
      vfl = 0
      paint()
      return
    }
    if (!raf) {
      lastT = performance.now()
      raf = requestAnimationFrame(step)
    }
  }

  return {
    stop,
    pressDown() {
      pressing = true
      cancelled = false
      el.classList.remove('is-cancelling')
      tSc = 0.88
      dSc = 1.0
      rSc = 0.16
      tAng = saved ? -6 : -14
      dAng = 1.0
      rAng = 0.18
      tFl = saved ? 0.78 : 0.24
      dFl = 1.0
      rFl = 0.18
      wake()
    },
    setCancelled(outside: boolean) {
      if (!pressing || outside === cancelled) return
      cancelled = outside
      el.classList.toggle('is-cancelling', outside)
      if (outside) {
        tSc = 0.98
        dSc = 1.0
        rSc = 0.22
        tAng = saved ? 0 : -22
        dAng = 1.0
        rAng = 0.22
        tFl = saved ? 1 : 0
        dFl = 1.0
        rFl = 0.22
      } else {
        tSc = 0.88
        dSc = 1.0
        rSc = 0.16
        tAng = saved ? -6 : -14
        dAng = 1.0
        rAng = 0.18
        tFl = saved ? 0.78 : 0.24
        dFl = 1.0
        rFl = 0.18
      }
      wake()
    },
    release(aborted: boolean) {
      const wasCancelled = aborted || cancelled
      pressing = false
      cancelled = false
      el.classList.remove('is-cancelling')
      tSc = 1
      dSc = wasCancelled ? 1.0 : 0.86
      rSc = 0.24
      tAng = saved ? 0 : -22
      dAng = 1.0
      rAng = 0.24
      tFl = saved ? 1 : 0
      dFl = 1.0
      rFl = 0.24
      wake()
      return wasCancelled
    },
    to(nextSaved: boolean, opt: { elastic?: boolean; pop?: boolean; instant?: boolean } = {}) {
      const prev = saved
      saved = nextSaved
      pressing = false
      cancelled = false
      el.classList.remove('is-cancelling')
      if (opt.instant || isReducedMotion()) {
        stop()
        sc = 1
        vsc = 0
        tSc = 1
        ang = saved ? 0 : -22
        vang = 0
        tAng = ang
        fl = saved ? 1 : 0
        vfl = 0
        tFl = fl
        paint()
        return
      }
      if (saved && opt.elastic) {
        tSc = 1
        dSc = 0.72
        rSc = 0.34
        vsc += 1.4
        tAng = 0
        dAng = 0.66
        rAng = 0.36
        vang += 160
        tFl = 1
        dFl = 1.0
        rFl = 0.28
      } else if (!saved && prev) {
        tSc = 1
        dSc = 1.0
        rSc = 0.28
        tAng = -22
        dAng = 1.0
        rAng = 0.26
        tFl = 0
        dFl = 1.0
        rFl = 0.26
      } else {
        tSc = 1
        dSc = 1.0
        rSc = 0.28
        tAng = saved ? 0 : -22
        dAng = 1.0
        rAng = 0.28
        tFl = saved ? 1 : 0
        dFl = 1.0
        rFl = 0.28
      }
      if (opt.pop && saved) {
        if (ringEl) {
          ringEl.classList.remove('pop')
          void ringEl.offsetWidth
          ringEl.classList.add('pop')
        }
        if (sparkEl) {
          sparkEl.classList.remove('launch')
          void sparkEl.getBoundingClientRect()
          sparkEl.classList.add('launch')
        }
      }
      wake()
    },
  }
}

export interface GlimBookmarkButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  saved: boolean
  variant?: 'overlay' | 'icon' | 'detail'
  label?: string
}

export const GlimBookmarkButton = forwardRef<HTMLButtonElement, GlimBookmarkButtonProps>(function GlimBookmarkButton(
  { saved, variant = 'overlay', label, className = '', onClick, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, ...rest },
  forwardedRef,
) {
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const engineRef = useRef<SpringEngine | null>(null)
  const prevSavedRef = useRef(saved)
  const activePointerRef = useRef<number | null>(null)
  const suppressClickUntilRef = useRef(0)
  const [shownLabel, setShownLabel] = useState(label)
  const [blurSwap, setBlurSwap] = useState(false)

  useImperativeHandle(forwardedRef, () => buttonRef.current as HTMLButtonElement)

  useLayoutEffect(() => {
    const el = buttonRef.current
    if (!el) return
    const engine = createBookmarkSpring(el, saved)
    engineRef.current = engine
    return () => {
      engine.stop()
      engineRef.current = null
    }
    // Mount spring once per button instance; subsequent `saved` updates animate cleanly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const prev = prevSavedRef.current
    prevSavedRef.current = saved
    if (prev === saved) return
    engineRef.current?.to(saved, {
      elastic: saved && !prev,
      pop: saved && !prev,
    })
  }, [saved])

  useEffect(() => {
    if (label === shownLabel) return
    if (variant !== 'detail' || isReducedMotion()) {
      setShownLabel(label)
      setBlurSwap(false)
      return
    }
    setBlurSwap(true)
    const timer = setTimeout(() => {
      setShownLabel(label)
      setBlurSwap(false)
    }, 75)
    return () => clearTimeout(timer)
  }, [label, shownLabel, variant])

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    onPointerDown?.(event)
    if (event.defaultPrevented) return
    suppressClickUntilRef.current = 0
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (rest.disabled) return
    event.stopPropagation()
    activePointerRef.current = event.pointerId
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* ignore capture errors on synthetic events */
    }
    engineRef.current?.pressDown()
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    onPointerMove?.(event)
    if (activePointerRef.current !== event.pointerId) return
    const r = event.currentTarget.getBoundingClientRect()
    const pad = 14
    const outside =
      event.clientX < r.left - pad ||
      event.clientX > r.right + pad ||
      event.clientY < r.top - pad ||
      event.clientY > r.bottom + pad
    engineRef.current?.setCancelled(outside)
  }

  function finishPress(event: PointerEvent<HTMLButtonElement>, aborted: boolean) {
    if (activePointerRef.current !== event.pointerId) return
    activePointerRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* ignore */
    }
    const wasCancelled = engineRef.current?.release(aborted) ?? false
    if (wasCancelled) suppressClickUntilRef.current = performance.now() + 400
  }

  const baseClass =
    variant === 'overlay'
      ? `gl-ov glim-bm-btn${saved ? ' saved is-saved' : ''}`
      : variant === 'icon'
        ? `btn icon glim-bm-btn${saved ? ' saved-btn is-saved' : ''}`
        : `btn sm glim-bm-btn${saved ? ' saved-btn is-saved' : ' ghost'}`

  const initialPlainOp = saved ? 0 : 0.92
  const initialBirdOp = saved ? 1 : 0
  const initialBirdClip = saved ? 'inset(0 0 0% 0)' : 'inset(0 0 100% 0)'
  const initialHeadTransform = saved ? 'rotate(0deg) translate(0px,0px) scale(1)' : 'rotate(-22deg) translate(0px,18px) scale(0.88)'

  return (
    <button
      ref={buttonRef}
      type="button"
      data-detail={variant === 'detail' ? '1' : undefined}
      aria-pressed={saved}
      className={`${baseClass} ${className}`.trim()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={event => {
        onPointerUp?.(event)
        finishPress(event, false)
      }}
      onPointerCancel={event => {
        onPointerCancel?.(event)
        finishPress(event, true)
      }}
      onClick={event => {
        if (suppressClickUntilRef.current && performance.now() < suppressClickUntilRef.current) {
          suppressClickUntilRef.current = 0
          event.preventDefault()
          event.stopPropagation()
          return
        }
        onClick?.(event)
      }}
      {...rest}
    >
      <span className="glim-bm-ring" aria-hidden="true" />
      <svg className="glim-bm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          className="bm-plain"
          style={{ opacity: initialPlainOp }}
          d="M5.5 5.2 C5.5 3.98 6.48 3 7.7 3 H16.3 C17.52 3 18.5 3.98 18.5 5.2 V20.15 C18.5 20.92 17.64 21.38 17.0 20.94 L12.56 17.88 C12.22 17.65 11.78 17.65 11.44 17.88 L7.0 20.94 C6.36 21.38 5.5 20.92 5.5 20.15 Z"
        />
        <g transform="translate(-1.49, 0.43) scale(0.05396)">
          <path
            className="bm-bird-body"
            style={{ opacity: initialBirdOp, clipPath: initialBirdClip }}
            d={GLIM_BOOKMARK_BODY_PATH}
          />
          <path
            className="bm-bird-head"
            style={{ opacity: initialBirdOp, transform: initialHeadTransform }}
            d={GLIM_BOOKMARK_FLAP_PATH}
          />
          <rect className="bm-spark-flash" x="372" y="66" width="69" height="69" rx="14" ry="14" />
        </g>
      </svg>
      {variant === 'detail' && shownLabel ? (
        <span className={blurSwap ? 'bm-lbl blur-swap' : 'bm-lbl'}>{shownLabel}</span>
      ) : null}
    </button>
  )
})
