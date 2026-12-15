import { LicenseTypeSchema, type LicenseType } from '@glim/contracts'
import { Select } from './Select.js'
import { useLocale, type MessageKey } from '../../i18n/locale.js'

const labels = {
  INTERNAL_ORIGINAL: 'internal_original',
  COMMERCIAL: 'commercial',
  EXTERNAL_INSPIRATION: 'external_inspiration',
  CONFIDENTIAL: 'confidential',
} satisfies Record<LicenseType, MessageKey>

const shortLabels = {
  INTERNAL_ORIGINAL: 'short_internal',
  COMMERCIAL: 'short_commercial',
  EXTERNAL_INSPIRATION: 'short_inspo',
  CONFIDENTIAL: 'short_confidential',
} satisfies Record<LicenseType, MessageKey>

const tones = {
  INTERNAL_ORIGINAL: 'ok',
  COMMERCIAL: 'ok',
  EXTERNAL_INSPIRATION: 'warn',
  CONFIDENTIAL: 'danger',
} as const

export function LicenseSelect({ value, onChange, disabled }: {
  value: LicenseType; onChange: (value: LicenseType) => void; disabled: boolean
}) {
  const { t } = useLocale()
  return <label className="field">{t('license_type')}
    <Select name="licenseType" data-license={value} value={value} disabled={disabled}
      indicator={tones[value]}
      onChange={event => onChange(LicenseTypeSchema.parse(event.target.value))}>
      {LicenseTypeSchema.options.map(item => (
        <option key={item} value={item} data-indicator={tones[item]}>{t(labels[item])}</option>
      ))}
    </Select>
  </label>
}

export function LicenseBadge({ license }: { license: LicenseType }) {
  const { t } = useLocale()
  return <span className="license-badge" data-license={license}>{t(labels[license])}</span>
}

export function LicenseCornerBadge({ license }: { license: LicenseType }) {
  const { t } = useLocale()
  const full = t(labels[license])
  return (
    <span className="lic-corner" data-license={license} title={full} aria-label={full}>
      <i className="lic-dot" aria-hidden="true" />
      <span className="lic-tx">{t(shortLabels[license])}</span>
    </span>
  )
}
