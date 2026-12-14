import type { LicenseType } from '@glim/contracts'
import { useLocale, type MessageKey } from '../../i18n/locale.js'

const labels = {
  INTERNAL_ORIGINAL: 'internal_original',
  COMMERCIAL: 'commercial',
  EXTERNAL_INSPIRATION: 'external_inspiration',
  CONFIDENTIAL: 'confidential',
} satisfies Record<LicenseType, MessageKey>

export function LicenseBadge({ license }: { license: LicenseType }) {
  const { t } = useLocale()
  return <span className="license-badge" data-license={license}>{t(labels[license])}</span>
}
