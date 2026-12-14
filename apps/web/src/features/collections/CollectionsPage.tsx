import type { CollectionDto, UserDto } from '@glim/contracts'
import { Bookmark, Folder, FolderPlus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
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
  const { t } = useCopy()
  const { notify, feedback } = useFeedback()
  const [data, setData] = useState<{ rows: CollectionDto[]; owner: string }>()
  const [revision, setRevision] = useState(0)
  const [failed, setFailed] = useState(false)
  const [selection, setSelection] = useState<string>()
  const [detail, setDetail] = useState<CollectionDetail>()
  const [assetId, setAssetId] = useState<string>()
  const [edit, setEdit] = useState<'create' | 'rename' | 'delete'>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = () => setRevision(n => n + 1)
  useEffect(() => { setSelection(undefined) }, [view, userId])
  useEffect(() => {
    const ctrl = new AbortController()
    const get = <T,>(path: string) => referenceApi<T>(path, 'GET', undefined, ctrl.signal)
    setFailed(false)
    void Promise.all([get<CollectionDto[]>('collections'), userId ?? get<UserDto>('auth/me').then(user => user.id)])
      .then(([rows, owner]) => {
        if (!ctrl.signal.aborted) setData({ rows, owner })
      }).catch(() => { if (!ctrl.signal.aborted) { setFailed(true); setData(undefined) } })
    return () => ctrl.abort()
  }, [userId, revision])
  const rows = data?.rows ?? []
  const favorite = rows.find(row => row.isFavorite)
  const mine = rows.filter(row => row.ownerId === data?.owner && !row.isFavorite)
  const shared = rows.filter(row => row.isShared && row.ownerId !== data?.owner)
  const selected = selection === 'favorites' || (!selection && view === 'favorites') ? favorite :
    rows.find(row => row.id === selection) ?? mine[0] ?? shared[0] ?? favorite
  const id = selected?.id
  const owned = selected && selected.ownerId === data?.owner
  useEffect(() => {
    setDetail(undefined)
    if (!id) return
    const ctrl = new AbortController()
    void referenceApi<CollectionDetail>('collections/' + id, 'GET', undefined, ctrl.signal)
      .then(result => { if (!ctrl.signal.aborted) setDetail(result) })
      .catch(() => { if (!ctrl.signal.aborted) setFailed(true) })
    return () => ctrl.abort()
  }, [id, revision])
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
        setSelection(created.id)
      } else if (edit === 'rename' && id) {
        await referenceApi('collections/' + id, 'PATCH', { name })
      } else if (edit === 'delete' && id) {
        await referenceApi('collections/' + id, 'DELETE')
        setSelection(undefined)
      }
    })
  }
  function entry(row: CollectionDto) {
    return <button type="button" key={row.id} className="ref-line" aria-current={row.id === id}
      onClick={() => { setFailed(false); setSelection(row.id) }}>
      {row.isShared ? <Users /> : <Folder />}<span className="ref-grow">{row.name}</span>{row.itemCount}
    </button>
  }
  const visible = detail?.collection.id === id ? detail?.items : undefined
  return <section className="ref-collections ref-stack">
    <header className="ref-row ref-split">
      <h1>{t('collections')}</h1>
      <Button variant="primary" onClick={() => { setName(''); setEdit('create') }}><FolderPlus />{t('create')}</Button>
    </header>
    {failed && <div role="alert">{t('error')} <Button size="sm" onClick={refresh}>{t('retry')}</Button></div>}
    {!data && !failed && <p role="status">{t('loading')}</p>}
    {data && <div className="ref-collection-layout">
      <nav aria-label={t('collections')}>
        <button type="button" className="ref-line" aria-current={selected?.isFavorite || (selection === 'favorites' && !favorite)}
          onClick={() => setSelection('favorites')}>
          <Bookmark /><span className="ref-grow">{t('favorites')}</span>{favorite?.itemCount ?? 0}
        </button>
        <h3>{t('mine')}</h3>{mine.length ? mine.map(entry) : <p>{t('noFolders')}</p>}
        <h3>{t('shared')}</h3>{shared.length ? shared.map(entry) : <p>{t('noFolders')}</p>}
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
            <button type="button" onClick={() => (onOpenAsset ?? setAssetId)(asset.id)}>
              <div className="ref-cover">
                {asset.mediaType === 'UI_MOTION' ? <span>{asset.code}</span> :
                  <img loading="lazy" alt="" src={`/media/${asset.id}/thumb_480/${asset.currentVersion}`} />}
              </div>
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
    {edit && <ReferencePanel compact title={t(edit)} onClose={() => { if (!busy) setEdit(undefined) }}>
      <form className="ref-stack" onSubmit={event => { event.preventDefault(); submit() }}>
        {edit === 'delete' ? <p>{selected?.name} · {t('deleteHint')}</p>
          : <label className="field">{t('name')}<input className="input" required value={name} onChange={e => setName(e.target.value)} /></label>}
        <div className="ref-row">
          <Button disabled={busy} onClick={() => setEdit(undefined)}>{t('cancel')}</Button>
          <Button type="submit" disabled={busy || (edit !== 'delete' && !name.trim())} variant={edit === 'delete' ? 'danger' : 'primary'}>
            {edit === 'delete' ? t('delete') : t('save')}
          </Button>
        </div>
      </form>
    </ReferencePanel>}
    {assetId && <AssetDetailDrawer assetId={assetId} onClose={() => { setAssetId(undefined); refresh() }} />}
    {feedback}
  </section>
}
