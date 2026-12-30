import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { stepSpring1 } from './GlimBookmarkButton.js'
import './glim-actions.css'

export interface SpringSegOption<T extends string> {
  value: T
  label: ReactNode
  badge?: ReactNode
  dot?: ReactNode
}

function isReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function SpringSeg<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  options: readonly SpringSegOption<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel?: string
  className?: string
}) {
  const segRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLSpanElement>(null)
  const stateRef = useRef({
    x: 0,
    vx: 0,
    w: 0,
    vw: 0,
    tx: 0,
    tw: 0,
    raf: 0,
    lastT: 0,
    initialized: false,
  })

  useLayoutEffect(() => {
    const seg = segRef.current
    const thumb = thumbRef.current
    const fill = thumb?.querySelector<HTMLElement>('.s-fill')
    const end = thumb?.querySelector<HTMLElement>('.s-end')
    if (!seg || !thumb || !fill || !end) return
    const st = stateRef.current

    function stop() {
      if (st.raf) {
        cancelAnimationFrame(st.raf)
        st.raf = 0
      }
    }

    function apply() {
      if (!thumb || !fill || !end) return
      // Only stretch the flat center. Both 8px corners keep their natural shape.
      thumb.style.transform = `translate3d(${st.x.toFixed(2)}px, 0, 0)`
      fill.style.transform = `scaleX(${Math.max(1, st.w - 16).toFixed(2)})`
      end.style.transform = `translate3d(${(st.w - 9).toFixed(2)}px, 0, 0)`
    }

    function measureActive(): [number, number] | null {
      if (!seg) return null
      const active = seg.querySelector<HTMLButtonElement>('button.on') ?? seg.querySelector<HTMLButtonElement>('button')
      if (!active) return null
      const sr = seg.getBoundingClientRect()
      const br = active.getBoundingClientRect()
      if (!br.width) return null
      return [br.left - sr.left - seg.clientLeft, br.width]
    }

    function snap(m: [number, number]) {
      stop()
      st.x = m[0]
      st.tx = m[0]
      st.w = m[1]
      st.tw = m[1]
      st.vx = 0
      st.vw = 0
      st.initialized = true
      apply()
    }

    function step(now: number) {
      const dt = Math.min(0.032, (now - st.lastT) / 1000 || 0.016)
      st.lastT = now
      ;[st.x, st.vx] = stepSpring1(st.x, st.vx, st.tx, 1.0, 0.28, dt)
      ;[st.w, st.vw] = stepSpring1(st.w, st.vw, st.tw, 1.0, 0.28, dt)
      apply()
      if (
        Math.abs(st.x - st.tx) < 0.12 &&
        Math.abs(st.vx) < 0.5 &&
        Math.abs(st.w - st.tw) < 0.12 &&
        Math.abs(st.vw) < 0.5
      ) {
        st.x = st.tx
        st.w = st.tw
        st.vx = 0
        st.vw = 0
        apply()
        st.raf = 0
        return
      }
      st.raf = requestAnimationFrame(step)
    }

    const target = measureActive()
    if (target && (!st.initialized || isReducedMotion())) {
      snap(target)
    } else if (target && (st.x !== target[0] || st.w !== target[1])) {
      st.tx = target[0]
      st.tw = target[1]
      if (!st.raf) {
        st.lastT = performance.now()
        st.raf = requestAnimationFrame(step)
      }
    }

    const onResize = () => {
      const next = measureActive()
      // A newly attached observer also reports the current size on every tab change.
      if (next && (!st.initialized || next[0] !== st.tx || next[1] !== st.tw)) snap(next)
    }
    window.addEventListener('resize', onResize, { passive: true })
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onResize)
      ro.observe(seg)
    }
    return () => {
      stop()
      window.removeEventListener('resize', onResize)
      ro?.disconnect()
    }
  }, [value, options.length])

  return (
    <div ref={segRef} className={`spring-seg ${className}`.trim()} role="tablist" aria-label={ariaLabel}>
      <span ref={thumbRef} className="s-thumb" aria-hidden="true">
        <span className="s-fill" />
        <span className="s-end" />
      </span>
      {options.map(option => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={active ? 'on' : ''}
            onClick={() => onChange(option.value)}
          >
            {option.label}
            {option.badge}
            {option.dot}
          </button>
        )
      })}
    </div>
  )
}
