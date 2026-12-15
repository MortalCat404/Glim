import type { AssetTombstoneDto } from '@glim/contracts'
import { Archive } from 'lucide-react'
import { useCopy } from './copy.js'
import './reference.css'

export function AssetTombstoneView({ tombstone }: { tombstone: AssetTombstoneDto }) {
  const { locale, t } = useCopy()
  return (
    <div className="ref-tomb-wrap">
      <article className="ref-tomb">
        <div className="ref-tomb-ic" aria-hidden="true"><Archive /></div>
        <h2>{tombstone.code} · {t('archived')}</h2>
        <p className="ref-tomb-reason">{tombstone.archiveReason}</p>
        <p className="ref-tomb-time">
          {t('archivedAt')}{' '}
          <time dateTime={tombstone.archivedAt}>{new Date(tombstone.archivedAt).toLocaleString(locale)}</time>
        </p>
        <p className="ref-tomb-note">{t('tombstoneNote')}</p>
      </article>
    </div>
  )
}
