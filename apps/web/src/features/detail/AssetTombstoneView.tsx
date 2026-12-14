import type { AssetTombstoneDto } from '@glim/contracts'
import { Archive } from 'lucide-react'
import { useCopy } from './copy.js'
import './reference.css'

export function AssetTombstoneView({ tombstone }: { tombstone: AssetTombstoneDto }) {
  const { locale, t } = useCopy()
  return <article className="ref-empty ref-stack">
    <h2 className="ref-row"><Archive />{tombstone.code} · {t('archived')}</h2>
    <p>{tombstone.archiveReason}</p>
    <p>{t('archivedAt')} <time dateTime={tombstone.archivedAt}>
      {new Date(tombstone.archivedAt).toLocaleString(locale)}
    </time></p>
  </article>
}
