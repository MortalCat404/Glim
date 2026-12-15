import { AssetDtoSchema } from '@glim/contracts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { AssetDetailDrawer } from '../features/detail/AssetDetailDrawer.js'
import { AssetTombstoneView } from '../features/detail/AssetTombstoneView.js'
import { ArchivedError, loadAssetDetail } from '../features/detail/reference-api.js'
import { useLocale } from '../i18n/locale.js'
import { useAppShell } from '../layouts/AppShell.js'
import { ApiClientError } from '../lib/api-client.js'

export function AssetDeepLinkPage() {
  const { user } = useAppShell()
  const { locale, t } = useLocale()
  const { assetId } = useParams({ from: '/workspace/assets/$assetId' })
  const valid = AssetDtoSchema.shape.id.safeParse(assetId).success
  const navigate = useNavigate()
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['asset', 'link', assetId], enabled: valid, retry: false, gcTime: 0,
    queryFn: ({ signal }) => loadAssetDetail(assetId, signal),
  })
  const error = query.error
  const unavailable = !valid || (error instanceof ApiClientError && [401, 403, 404].includes(error.status))
  return <section className="asset-link-page">
    {error instanceof ArchivedError ? <AssetTombstoneView tombstone={error.tombstone} />
      : unavailable ? <h1 role="alert">{locale === 'en' ? 'Asset not found or unavailable' : '素材不存在或无权查看'}</h1>
      : query.isError ? <button className="btn" onClick={() => void query.refetch()}>{t('request_failed')} · {t('retry')}</button>
      : query.isPending ? <p role="status">{t('library')}…</p>
      : <AssetDetailDrawer userId={user.id} assetId={assetId} initialDetail={query.data}
          onOpenAsset={id => void navigate({ to: '/assets/$assetId', params: { assetId: id } })}
          onArchived={() => void client.invalidateQueries({ queryKey: ['asset'] })}
          onClose={() => void navigate({ to: '/library', search: {}, replace: true })} />}
    <Link to="/library" search={{}} className="btn secondary">
      {locale === 'en' ? 'Back to library' : '返回灵感库'}
    </Link>
  </section>
}
