import type { AssetDto } from '@glim/contracts'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Link2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocale } from '../../i18n/locale.js'
import { validLink } from '../capture/shortcuts.js'
import type { GalleryAsset } from '../search/api.js'
import { loadAssetDetail } from './reference-api.js'
import './preview.css'

export function isBookmark(asset: GalleryAsset) {
  // Sanitization can withhold the URL while retaining its source domain.
  return asset.mediaType !== 'UI_MOTION' && !!(asset.sourceUrl || asset.sourceDomain) &&
    !asset.thumbHash && !asset.width && !asset.sha256
}

export function ExternalReference({ asset }: { asset: GalleryAsset }) {
  const { locale } = useLocale()
  const url = asset.sourceUrl && validLink(asset.sourceUrl) ? new URL(asset.sourceUrl) : null
  return <div className="external-reference">
    <span><Link2 aria-hidden />{asset.sourceDomain || url?.hostname}</span>
    <strong>{asset.title || asset.code}</strong>
    {url && <a href={url.href} target="_blank" rel="noopener noreferrer"
      onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      {locale === 'en' ? 'Open link' : '打开原链接'} <ArrowUpRight aria-hidden />
    </a>}
  </div>
}

// Collection and related-clip summaries omit the source and binary metadata.
// Resolve only visible summaries, never probe the media gateway for a file.
export function AssetPreview({ id, children }: { id: string; children: (asset: AssetDto) => ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const { t } = useLocale()
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '160px' })
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [])
  const query = useQuery({
    queryKey: ['asset', 'preview', id], enabled: visible, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => (await loadAssetDetail(id, signal)).asset,
  })
  return <div className="asset-preview" ref={host}>
    {query.isError ? <small>{t('request_failed')}</small> : query.data ? children(query.data) : null}
  </div>
}
