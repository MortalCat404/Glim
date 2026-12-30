import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useOptionalLocale } from '../../i18n/locale.js'
import { GlimAnimatedMark, GlimWordmarkEn, GlimWordmarkZh } from '../ui/BrandLockup.js'
import './brand-transition.css'

export type BrandTransitionVariant = 'full' | 'compact'
export type BrandTransitionPhase = 'idle' | 'enter' | 'exit'

export interface BrandTransitionRequest {
  variant?: BrandTransitionVariant
  caption?: string
  onSwap?: () => void | Promise<void>
  onDone?: () => void
}

export interface BrandTransitionTimings {
  swapAt: number
  exitAt: number
  doneAt: number
}

export function resolveTransitionTimings(
  variant: BrandTransitionVariant,
  reduced: boolean,
): BrandTransitionTimings {
  if (reduced) return { swapAt: 180, exitAt: 240, doneAt: 450 }
  return variant === 'compact'
    ? { swapAt: 190, exitAt: 470, doneAt: 780 }
    : { swapAt: 240, exitAt: 690, doneAt: 1080 }
}

interface OverlayState {
  runId: number
  phase: BrandTransitionPhase
  variant: BrandTransitionVariant
  caption: string
}

interface BrandTransitionContextValue {
  play: (request?: BrandTransitionRequest) => void
  active: boolean
}

const BrandTransitionContext = createContext<BrandTransitionContextValue | null>(null)

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function BrandTransitionProvider({ children }: { children: ReactNode }) {
  const locale = useOptionalLocale()
  const [state, setState] = useState<OverlayState>({
    runId: 0,
    phase: 'idle',
    variant: 'full',
    caption: '',
  })
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const settleTargetRef = useRef<HTMLElement | null>(null)
  const runCounterRef = useRef(0)

  const clearScheduled = useCallback(() => {
    for (const timer of timersRef.current) clearTimeout(timer)
    timersRef.current = []
    if (settleTargetRef.current) {
      settleTargetRef.current.classList.remove('shl-page-settle')
      settleTargetRef.current = null
    }
  }, [])

  useEffect(() => clearScheduled, [clearScheduled])

  const play = useCallback((request: BrandTransitionRequest = {}) => {
    clearScheduled()

    const variant: BrandTransitionVariant = request.variant ?? 'full'
    const caption = request.caption ?? ''
    const reduced = prefersReducedMotion()
    const { swapAt, exitAt, doneAt } = resolveTransitionTimings(variant, reduced)
    const runId = ++runCounterRef.current

    setState({ runId, phase: 'enter', variant, caption })

    timersRef.current.push(
      setTimeout(() => {
        if (runCounterRef.current !== runId) return
        void request.onSwap?.()
      }, swapAt),
    )

    timersRef.current.push(
      setTimeout(() => {
        if (runCounterRef.current !== runId) return
        setState(current => (current.runId === runId ? { ...current, phase: 'exit' } : current))
        if (!reduced && typeof document !== 'undefined') {
          const target = document.querySelector<HTMLElement>('main')
          if (target) {
            target.classList.remove('shl-page-settle')
            void target.offsetWidth
            target.classList.add('shl-page-settle')
            settleTargetRef.current = target
          }
        }
      }, exitAt),
    )

    timersRef.current.push(
      setTimeout(() => {
        if (runCounterRef.current !== runId) return
        if (settleTargetRef.current) {
          settleTargetRef.current.classList.remove('shl-page-settle')
          settleTargetRef.current = null
        }
        setState(current => (current.runId === runId ? { ...current, phase: 'idle' } : current))
        request.onDone?.()
      }, doneAt),
    )
  }, [clearScheduled])

  const value = useMemo<BrandTransitionContextValue>(() => ({
    play,
    active: state.phase !== 'idle',
  }), [play, state.phase])

  return (
    <BrandTransitionContext.Provider value={value}>
      {children}
      <div
        key={state.runId}
        className="shl-transition"
        hidden={state.phase === 'idle'}
        aria-hidden={state.phase === 'idle' ? 'true' : undefined}
        role={state.phase === 'idle' ? undefined : 'status'}
        aria-live={state.phase === 'idle' ? undefined : 'polite'}
        data-phase={state.phase}
        data-variant={state.variant}
        data-locale={locale}
      >
        <div className="shl-veil" />
        <div className="shl-stage">
          <div className="shl-lockup">
            <div className="shl-mark-wrap">
              <GlimAnimatedMark
                className="shl-mark"
                bodyClassName="shl-body"
                flapClassName="shl-flap"
                sheenClassName="shl-sheen"
                ringClassName="shl-spark-ring"
                sparkClassName="shl-spark"
                ringStrokeWidth={5}
                sheenOpacity={0.85}
              />
            </div>
            <div className="shl-wordmark-wrap" aria-hidden="true">
              <GlimWordmarkEn className="shl-en-svg" />
              <GlimWordmarkZh className="shl-zh-svg" />
            </div>
          </div>
          <div className="shl-caption">
            {state.caption ? (
              <>
                <span className="shl-caption-dot" aria-hidden="true" />
                <span>{state.caption}</span>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </BrandTransitionContext.Provider>
  )
}

export function useBrandTransition(): BrandTransitionContextValue {
  const value = useContext(BrandTransitionContext)
  if (!value) {
    return {
      active: false,
      play: (request?: BrandTransitionRequest) => {
        void request?.onSwap?.()
        request?.onDone?.()
      },
    }
  }
  return value
}
