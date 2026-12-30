import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { GlimAnimatedMark, GlimWordmarkEn, GlimWordmarkZh } from '../components/ui/BrandLockup.js'
import { BrandMark } from '../components/ui/BrandMark.js'
import { useLocale } from '../i18n/locale.js'
import darkBrushUrl from '../routes/auth/assets/login-art-min-dark-a.webp'
import darkroomUrl from '../routes/auth/assets/login-art-darkroom.webp'
import lightBrushUrl from '../routes/auth/assets/login-art-min-light-a.webp'
import lightStudioUrl from '../routes/auth/assets/login-art-daylight-studio.webp'
import { useOptionalTheme, type Theme } from '../styles/theme.js'
import { Preferences } from './Preferences.js'
import '../routes/auth/auth.css'

export interface AuthArtwork {
  src: string
  light: boolean
  nameZh: string
  nameEn: string
}

export const AUTH_ARTWORKS: Record<Theme, readonly AuthArtwork[]> = {
  dark: [
    { src: darkBrushUrl, light: false, nameZh: '01 · 飞白拾灵', nameEn: '01 · Brush & Glim' },
    { src: darkroomUrl, light: false, nameZh: '02 · 暗房灯台', nameEn: '02 · Darkroom Lightbox' },
  ],
  light: [
    { src: lightBrushUrl, light: true, nameZh: '01 · 白纸飞白', nameEn: '01 · Brush & Glim' },
    { src: lightStudioUrl, light: true, nameZh: '02 · 晨光灯台', nameEn: '02 · Sunlit Lightbox' },
  ],
}

const AUTH_ART_INTERVAL_MS = 5200

function isReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function supportsFineHover(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
}

function AuthArtworkCarousel({ theme }: { theme: Theme }) {
  const { locale, t } = useLocale()
  const pool = AUTH_ARTWORKS[theme]
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const layerRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const startedAtRef = useRef(0)
  const remainRef = useRef(AUTH_ART_INTERVAL_MS)
  const safeIndex = Math.min(index, pool.length - 1)
  const current = pool[safeIndex] ?? pool[0]!

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const schedule = useCallback((delay: number) => {
    clearTimer()
    const nextDelay = Math.max(200, delay)
    remainRef.current = nextDelay
    if (isReducedMotion() || paused || (typeof document !== 'undefined' && document.hidden)) return
    if (pool.length <= 1) return
    startedAtRef.current = performance.now()
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      if (isReducedMotion() || (typeof document !== 'undefined' && document.hidden)) return
      remainRef.current = AUTH_ART_INTERVAL_MS
      setIndex(prev => (prev + 1) % pool.length)
    }, nextDelay)
  }, [clearTimer, paused, pool.length])

  // Preload opposite-theme slides once mounted so circular theme reveal swaps cleanly.
  useEffect(() => {
    if (typeof Image === 'undefined') return
    const opposite: Theme = theme === 'dark' ? 'light' : 'dark'
    for (const item of AUTH_ARTWORKS[opposite]) {
      const preload = new Image()
      preload.src = item.src
    }
  }, [theme])

  useEffect(() => {
    schedule(remainRef.current)
    return clearTimer
  }, [safeIndex, theme, paused, schedule, clearTimer])

  useEffect(() => {
    if (typeof document === 'undefined') return
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (timerRef.current !== null) {
          remainRef.current = Math.max(200, remainRef.current - (performance.now() - startedAtRef.current))
          clearTimer()
        }
      } else if (!paused) {
        schedule(remainRef.current)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [paused, clearTimer, schedule])

  function handleSelect(next: number) {
    if (next < 0 || next >= pool.length || next === safeIndex) return
    remainRef.current = AUTH_ART_INTERVAL_MS
    setIndex(next)
  }

  function handlePointerEnter() {
    if (timerRef.current !== null) {
      remainRef.current = Math.max(200, remainRef.current - (performance.now() - startedAtRef.current))
      clearTimer()
    }
    setPaused(true)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (isReducedMotion() || !supportsFineHover() || !layerRef.current) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = ((event.clientX - rect.left) / rect.width - 0.5) * 2
    const ny = ((event.clientY - rect.top) / rect.height - 0.5) * 2
    layerRef.current.style.transform = `translate3d(${(-nx * 5).toFixed(1)}px,${(-ny * 5).toFixed(1)}px,0) scale(1.025)`
  }

  function handlePointerLeave() {
    if (layerRef.current) {
      layerRef.current.style.transform = 'translate3d(0,0,0) scale(1.01)'
    }
    setPaused(false)
  }

  return (
    <div
      className={current.light ? 'auth-visual-pane is-light' : 'auth-visual-pane'}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div className="auth-art-layer" ref={layerRef}>
        {pool.map((item, i) => {
          const active = i === safeIndex
          const alt = locale === 'en' ? item.nameEn : item.nameZh
          return (
            <img
              key={`${theme}-${item.src}`}
              className={active ? 'auth-art-slide on' : 'auth-art-slide'}
              data-auth-art-active={active ? 'true' : undefined}
              src={item.src}
              alt={alt}
              draggable={false}
            />
          )
        })}
      </div>
      {pool.length > 1 && (
        <div
          className={paused ? 'auth-dot-nav is-paused' : 'auth-dot-nav'}
          role="tablist"
          aria-label={t('auth_switch_artwork')}
        >
          {pool.map((item, i) => {
            const active = i === safeIndex
            const label = locale === 'en' ? item.nameEn : item.nameZh
            return (
              <button
                key={`${theme}-${i}-${active ? 'on' : 'off'}`}
                type="button"
                role="tab"
                className={active ? 'auth-dot-btn on' : 'auth-dot-btn'}
                title={label}
                aria-label={label}
                aria-selected={active}
                onClick={() => handleSelect(i)}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

export interface AuthLayoutProps {
  children: ReactNode
  variant?: 'card' | 'split'
  igniting?: boolean
  sparkPulse?: boolean
  footer?: ReactNode
}

export function AuthLayout({
  children,
  variant = 'card',
  igniting = false,
  sparkPulse = false,
  footer,
}: AuthLayoutProps) {
  const theme = useOptionalTheme()
  const { locale, t } = useLocale()
  const wrapClass = igniting ? 'auth-wrap igniting' : 'auth-wrap'

  return (
    <main className={wrapClass} data-locale={locale}>
      <div className="auth-stage-pattern" aria-hidden="true">
        <div className="auth-stage-dots" />
        <div className="auth-stage-grain" />
        <div className="auth-stage-marks">
          <span className="auth-stage-mark tl" />
          <span className="auth-stage-mark tr" />
          <span className="auth-stage-mark bl" />
          <span className="auth-stage-mark br" />
        </div>
      </div>
      <div className="auth-stage-lights" aria-hidden="true">
        <div className="auth-stage-rig">
          <div className="auth-stage-orb auth-stage-orb-violet" />
          <div className="auth-stage-orb auth-stage-orb-apricot" />
        </div>
      </div>

      <div className="auth-topbar">
        <div className="auth-top-tools"><Preferences /></div>
      </div>

      {variant === 'split' ? (
        <section className="auth-split-card" aria-label={t('auth_region_label')}>
          <AuthArtworkCarousel theme={theme} />
          <div className="auth-form-pane">
            <div className="auth-form-col">
              <div className="auth-main-stack">
                <div className="auth-brand-row">
                  <div
                    className={sparkPulse ? 'auth-brand-lockup spark-pulse' : 'auth-brand-lockup'}
                    aria-label={locale === 'en' ? 'Glim' : '拾灵 Glim'}
                  >
                    <GlimAnimatedMark
                      className="auth-b-mark"
                      flapClassName="auth-b-flap"
                      sheenClassName="auth-b-sheen"
                      ringClassName="auth-b-ring"
                      sparkClassName="auth-b-spark"
                      ringStrokeWidth={6}
                      sheenOpacity={0.88}
                    />
                    <span className="auth-brand-word" aria-hidden="true">
                      <GlimWordmarkEn className="auth-brand-en-svg" />
                      <GlimWordmarkZh className="auth-brand-zh-svg" />
                    </span>
                  </div>
                </div>
                {children}
              </div>
              {footer ? <div className="auth-foot">{footer}</div> : null}
            </div>
          </div>
        </section>
      ) : (
        <section className="auth-card">
          <BrandMark />
          {children}
        </section>
      )}
    </main>
  )
}
