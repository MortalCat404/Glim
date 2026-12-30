import type { ContributionCitationDto, ContributionStatsDto } from '@glim/contracts'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Bot, Clock3, Copy, Folder, Inbox, Plus, ShoppingBasket } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge } from '../../components/ui/Badge.js'
import { Button } from '../../components/ui/Button.js'
import { PageHeader, PageShell } from '../../components/ui/PageShell.js'
import { Select } from '../../components/ui/Select.js'
import { useLocale } from '../../i18n/locale.js'
import { useAppShell } from '../../layouts/AppShell.js'
import { roleMessageKeys } from '../../layouts/Topbar.js'
import { copy as referenceCopy } from '../detail/copy.js'
import { useReferenceActions } from '../detail/useReferenceActions.js'
import { AssetCard } from '../library/AssetCard.js'
import { GalleryViewModes, usePureGallery } from '../library/GalleryControls.js'
import { contributionKey, loadContributions, type ContributionSort } from './api.js'
import { citationCopy, contributionsCopy } from './copy.js'
import './contributions.css'

function ContributionStats({ stats }: { stats: ContributionStatsDto }) {
  const { locale } = useLocale()
  const copy = contributionsCopy[locale]
  const format = new Intl.NumberFormat(locale)
  const weekly = stats.weeklyCitations > 0
  return <div className="contribution-stats">
    <div><span>{copy.published}</span><strong>{format.format(stats.publishedCount)}</strong></div>
    <div><span>{copy.total}</span><strong>{format.format(stats.totalCitations)}</strong></div>
    <div><span>{copy.weekly}</span>
      <strong data-positive={weekly}>{weekly && '+'}{format.format(stats.weeklyCitations)}</strong>
    </div>
    <Link to="/inbox" search={{}}>
      <span>{copy.pending}<ArrowRight aria-hidden /></span><strong>{format.format(stats.inboxPendingCount)}</strong>
    </Link>
  </div>
}

const icons = { MCP_AGENT: Bot, WEB_COPY: Copy, WEB_BASKET: ShoppingBasket, COLLECTION: Folder }

function CitationFeed({ stale, items }: { stale: number; items: ContributionCitationDto[] }) {
  const { locale } = useLocale()
  const { openAssetDetail } = useAppShell()
  const copy = contributionsCopy[locale]
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  return <aside className="contribution-feed" aria-labelledby="citation-feed-heading">
    <h2 id="citation-feed-heading">{copy.feed}</h2>
    {stale > 0 && <Link className="contribution-reminder" to="/inbox" search={{}}>
      <Clock3 aria-hidden />{copy.stale(stale)}<ArrowRight aria-hidden />
    </Link>}
    {!items.length ? <p className="contribution-empty">{copy.emptyFeed}</p> :
      <ol>{items.map(item => {
        const Icon = icons[item.source]
        const { subject, action } = citationCopy(item, locale)
        return <li key={item.id}>
          <button type="button" onClick={() => openAssetDetail(item.assetId)}>
            <span className="citation-icon"><Icon aria-hidden /></span>
            <span><strong>{subject}</strong>{action}
              <span className="citation-meta">
                <code>#{item.assetCode}</code>
                <time dateTime={item.createdAt}>{format.format(new Date(item.createdAt))}</time>
              </span>
            </span>
          </button>
        </li>
      })}</ol>}
  </aside>
}

export function ContributionsPage() {
  const { user, openCapture, openAssetDetail } = useAppShell()
  const { locale, t } = useLocale()
  const copy = contributionsCopy[locale]
  const [sort, setSort] = useState<ContributionSort>('citations')
  const view = usePureGallery()
  const { actions, setNavList, overlays } = useReferenceActions(user.id)
  const query = useQuery({
    queryKey: contributionKey(user.id, sort),
    queryFn: ({ signal }) => loadContributions(sort, signal),
    placeholderData: keepPreviousData, retry: false, gcTime: 0,
  })
  const { data } = query
  const navList = useMemo(
    () => (data?.assets ?? []).map(item => ({ id: item.id, title: item.title || item.code })),
    [data?.assets],
  )
  useEffect(() => { setNavList(navList) }, [navList, setNavList])
  const capture = <Button variant="primary" onClick={() => openCapture('media')}><Plus aria-hidden />{t('capture')}</Button>
  return <PageShell className="contributions-page">
    <PageHeader title={t('contributions_title')} actions={capture}
      description={<>{user.name}<Badge>{t(roleMessageKeys[user.role])}</Badge></>} />
    {query.isError ? <p role="alert">{t('request_failed')} <Button onClick={() => void query.refetch()}>{t('retry')}</Button></p>
      : !data ? <p role="status">{referenceCopy(locale, 'loading')}</p> : <>
        <ContributionStats stats={data.stats} />
        <div className="contribution-content">
          <section aria-labelledby="my-assets-heading" aria-busy={query.isFetching}>
            <div className="contribution-toolbar">
              <div className="contribution-heading">
                <h2 id="my-assets-heading">{copy.assets}</h2>
                <span className="contribution-sub">{copy.assetsSub}</span>
              </div>
              {!!data.assets.length && <div className="contribution-controls">
                <Select aria-label={copy.sort} value={sort}
                  onChange={event => setSort(event.target.value === 'newest' ? 'newest' : 'citations')}>
                  <option value="citations">{copy.citations}</option>
                  <option value="newest">{copy.newest}</option>
                </Select>
                <GalleryViewModes {...view} />
              </div>}
            </div>
            {data.assets.length ? <>
              <div className="contribution-gallery" data-pure={view.pure}>
                {data.assets.map(asset => <AssetCard key={asset.id} asset={asset} pure={view.pure}
                  ratio="4 / 3" {...actions} />)}
              </div>
              {data.stats.publishedCount > data.assets.length && <p className="contribution-limit">{copy.limit(data.assets.length)}</p>}
            </> : <div className="contribution-empty">
              <p>{copy.emptyAssets}</p>
              <div className="page-actions">{capture}
                {data.stats.inboxPendingCount > 0 && <Link className="btn secondary" to="/inbox" search={{}}>
                  <Inbox aria-hidden />{copy.review}
                </Link>}
              </div>
            </div>}
          </section>
          <CitationFeed stale={data.stats.staleInboxCount} items={data.recentCitations} />
        </div>
      </>}
    {overlays}
  </PageShell>
}
