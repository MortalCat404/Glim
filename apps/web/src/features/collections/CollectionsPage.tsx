import type { CollectionDto, UserDto } from '@glim/contracts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from '@tanstack/react-router'
import { Bookmark, Folder, FolderPlus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PageHeader, PageShell } from '../../components/ui/PageShell.js'
import { Button } from '../../components/ui/Button.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { MediaCanvas } from '../library/AssetCard.js'
import { AssetPreview } from '../detail/AssetPreview.js'
import { validateFilters } from '../../layouts/navigation.js'
import { AssetDetailDrawer } from '../detail/AssetDetailDrawer.js'
import { useCopy } from '../detail/copy.js'
import { referenceApi, type CollectionDetail } from '../detail/reference-api.js'
import { ReferencePanel, useFeedback } from '../detail/reference-ui.js'
import './collections.css'

export interface CollectionsPageProps {
  userId?: string
  view?: 'favorites' | undefined
  onOpenAsset?: (id: string) => void
}

export function CollectionsPage({ userId, view, onOpenAsset }: CollectionsPageProps) {
  const { t, locale } = useCopy()
  const { notify } = useFeedback()
  const client = useQueryClient()
  const navigate = useNavigate()
  const { collectionId } = validateFilters(useLocation().search)
  const listKey = ['collections', 'page', userId] as const
  const list = useQuery({
    queryKey: listKey, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => {
      const get = <T,>(path: string) => referenceApi<T>(path, 'GET', undefined, signal)
      const [rows, owner] = await Promise.all([get<CollectionDto[]>('collections'), userId ?? get<UserDto>('auth/me').then(user => user.id)])
      return { rows, owner }
    },
  })
  const data = list.data
  const [assetId, setAssetId] = useState<string>()
  const [edit, setEdit] = useState<'create' | 'rename' | 'delete'>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  function select(row?: CollectionDto, replace = false) {
    return navigate({
      to: '/collections', replace,
      search: row?.isFavorite ? { view: 'favorites' } : row ? { collectionId: row.id } : {},
    })
  }
  useEffect(() => { setEdit(undefined) }, [collectionId, view, userId])
  const rows = data?.rows ?? []
  const favorite = rows.find(row => row.isFavorite)
  const mine = rows.filter(row => row.ownerId === data?.owner && !row.isFavorite)
  const shared = rows.filter(row => row.isShared && row.ownerId !== data?.owner)
  const selected = view === 'favorites' ? favorite :
    rows.find(row => row.id === collectionId) ?? mine[0] ?? shared[0] ?? favorite
  const id = selected?.id
  const owned = selected && selected.ownerId === data?.owner
  const detailQuery = useQuery({
    queryKey: ['collection', id], enabled: !!id, retry: false, gcTime: 0,
    queryFn: ({ signal }) => referenceApi<CollectionDetail>('collections/' + id, 'GET', undefined, signal),
  })
  const detail = detailQuery.data
  const failed = list.isError || detailQuery.isError
  function refresh() {
    void client.invalidateQueries({ queryKey: ['collections'] })
    if (id && edit !== 'delete' && edit !== 'create') void client.invalidateQueries({ queryKey: ['collection', id] })
  }
  async function mutate(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await action()
      setEdit(undefined)
      refresh()
    } catch { notify(t('error')) } finally { setBusy(false) }
  }
  function submit() {
    void mutate(async () => {
      if (edit === 'create') {
        const created = await referenceApi<CollectionDto>('collections', 'POST', { name })
        client.setQueryData(listKey, { owner: created.ownerId, rows: [created, ...rows] })
        await select(created)
      } else if (edit === 'rename' && id) {
        await referenceApi('collections/' + id, 'PATCH', { name })
      } else if (edit === 'delete' && id) {
        await referenceApi('collections/' + id, 'DELETE')
        await client.cancelQueries({ queryKey: listKey })
        const remaining = rows.filter(row => row.id !== id)
        const next = [...mine, ...shared].find(row => row.id !== id) ?? favorite
        // The selected ID is derived from the list. Remove the row synchronously
        // before navigation so even a stale route cannot re-enable this query.
        client.setQueryData(listKey, { owner: data?.owner, rows: remaining })
        await select(next, true)
        client.removeQueries({ queryKey: ['collection', id] })
      }
    })
  }
  function entry(row: CollectionDto) {
    return <button type="button" key={row.id} className="ref-line" aria-current={row.id === id}
      onClick={() => void select(row)}>
      {row.isShared ? <Users /> : <Folder />}<span className="ref-grow">{row.name}</span>{row.itemCount}
    </button>
  }
  const visible = detail?.collection.id === id ? detail?.items : undefined
  return <PageShell className="ref-collections">
    <PageHeader title={t('collections')} actions={
      <Button variant="primary" onClick={() => { setName(''); setEdit('create') }}><FolderPlus />{t('create')}</Button>
    } />
    {failed && <div role="alert">{t('error')} <Button size="sm" onClick={refresh}>{t('retry')}</Button></div>}
    {!data && !failed && <p role="status">{t('loading')}</p>}
    {data && <div className="ref-collection-layout">
      <nav aria-label={t('collections')}>
        <button type="button" className="ref-line" aria-current={selected?.isFavorite || (view === 'favorites' && !favorite)}
          onClick={() => void navigate({ to: '/collections', search: { view: 'favorites' } })}>
          <Bookmark /><span className="ref-grow">{t('favorites')}</span>{favorite?.itemCount ?? 0}
        </button>
        <h3>{t('mine')}</h3>{mine.length ? mine.map(entry) : <p>{t('noFolders')}</p>}
        <h3>{t('shared')}</h3>{shared.length ? shared.map(entry) : <p>{t('noShared')}</p>}
      </nav>
      <div className="ref-stack">
        <div className="ref-row ref-split">
          <h2>{!selected || selected.isFavorite ? t('favorites') : selected.name}</h2>
          {owned && !selected.isFavorite && <div className="ref-row">
            <Button size="sm" disabled={busy} onClick={() => { setName(selected.name); setEdit('rename') }}>{t('rename')}</Button>
            <Button size="sm" disabled={busy} onClick={() => void mutate(async () => {
              await referenceApi('collections/' + id, 'PATCH', { isShared: !selected.isShared })
            })}>{selected.isShared ? t('unshare') : t('share')}</Button>
            <Button size="sm" disabled={busy} variant="danger" onClick={() => setEdit('delete')}>{t('delete')}</Button>
          </div>}
        </div>
        {selected && !visible && !failed && <p role="status">{t('loading')}</p>}
        {(!selected || visible?.length === 0) && <p className="ref-empty">{t('noItems')}</p>}
        <div className="ref-collection-grid">
          {visible?.map(({ asset }) => <article key={asset.id} data-glim-reference={asset.id}>
            <div className="ref-cover" onClick={event => {
              if (!(event.target as Element).closest('button, a')) (onOpenAsset ?? setAssetId)(asset.id)
            }}>
              <AssetPreview id={asset.id}>{full => <MediaCanvas asset={full} ratio="16 / 10" />}</AssetPreview>
            </div>
            <button type="button" onClick={() => (onOpenAsset ?? setAssetId)(asset.id)}>
              <strong>{asset.title ?? asset.code}</strong>
            </button>
            <div className="ref-row ref-split">
              <LicenseBadge license={asset.licenseType} />
              {owned && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void mutate(async () => {
                await referenceApi(`collections/${id}/items/${asset.id}`, 'DELETE')
              })}>{t('remove')}</Button>}
            </div>
          </article>)}
        </div>
      </div>
    </div>}
    {edit && edit !== 'delete' && <ReferencePanel compact title={t(edit)} onClose={() => { if (!busy) setEdit(undefined) }}>
      <form className="ref-stack" onSubmit={event => { event.preventDefault(); submit() }}>
        <label className="field">{t('name')}<input className="input" required value={name} onChange={e => setName(e.target.value)} /></label>
        <div className="ref-row" style={{ justifyContent: 'flex-end' }}>
          <Button disabled={busy} onClick={() => setEdit(undefined)}>{t('cancel')}</Button>
          <Button type="submit" disabled={busy || !name.trim()} variant="primary">
            {t('save')}
          </Button>
        </div>
      </form>
    </ReferencePanel>}
    <ConfirmDialog
      open={edit === 'delete'}
      tone="danger"
      title={selected ? (locale === 'en' ? `${t('delete')} “${selected.name}”?` : `${t('delete')}「${selected.name}」？`) : t('delete')}
      description={t('deleteHint')}
      confirmLabel={t('delete')}
      cancelLabel={t('cancel')}
      busy={busy}
      onClose={() => { if (!busy) setEdit(undefined) }}
      onConfirm={submit}
    />
    {assetId && (
      <AssetDetailDrawer
        assetId={assetId}
        userId={userId}
        navItems={visible?.map(row => ({ id: row.asset.id, title: row.asset.title || row.asset.code }))}
        onFavoriteChange={() => refresh()}
        onClose={() => { setAssetId(undefined); refresh() }}
      />
    )}
  </PageShell>
}
