import { useLocale } from '../../i18n/locale.js'
import { GlimAnimatedMark, GlimWordmarkEn, GlimWordmarkZh } from './BrandLockup.js'

export function BrandMark({ appName, iconOnly = false }: { appName?: string; iconOnly?: boolean }) {
  const { locale, t } = useLocale()
  const label = appName ?? t('app_name')
  const useVectorWordmark = !appName && !iconOnly

  return (
    <span
      className="brand-mark"
      data-locale={locale}
      data-icon-only={iconOnly ? 'true' : undefined}
    >
      <GlimAnimatedMark
        className="brand-mark-svg"
        flapClassName="brand-flap"
        sheenClassName="brand-sheen"
        ringClassName="brand-ring"
        sparkClassName="brand-spark"
        ringStrokeWidth={6}
        sheenOpacity={0.88}
      />
      {useVectorWordmark ? (
        <>
          <span className="brand-words" aria-hidden="true">
            <GlimWordmarkEn className="brand-en-svg" />
            <GlimWordmarkZh className="brand-zh-svg" />
          </span>
          <span className="sr-only">{label}</span>
        </>
      ) : (
        <span className={iconOnly ? 'sr-only' : 'wordmark'}>{label}</span>
      )}
    </span>
  )
}
