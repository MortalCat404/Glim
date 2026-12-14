import { useLocale } from '../../i18n/locale.js'

export function BrandMark({ appName, iconOnly = false }: { appName?: string; iconOnly?: boolean }) {
  const { t } = useLocale()
  const label = appName ?? t('app_name')
  return (
    <span className="brand-mark">
      <svg viewBox="112 38 336 356" fill="none" aria-hidden="true">
        <path fill="#6C4ACC" d="M144 114 C128 114 118 122 118 138 L118 372 Q118 383 130 380 L239 306 Q248.5 300 258 306 L367 383 Q382 390 382 372 L382 204 C382 186 374 179 354 173 Z" />
        <path className="flap" fill="#6C4ACC" d="M132 113 C136 107 146 103 162 97 L314 48 C332 42 350 44 360 53 C366 58 367 63 364 64 C350 66 344 77 340 96 C336 113 333 132 330 151 L174 111 C154 106 140 107 132 113 Z" />
        <rect className="spark" fill="#F2B476" x="372" y="66" width="69" height="69" rx="14" />
      </svg>
      <span className={iconOnly ? 'sr-only' : 'wordmark'}>{label}</span>
    </span>
  )
}
