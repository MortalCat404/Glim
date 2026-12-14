import { Popover } from '@base-ui/react/popover'
import type { CollectionDto, UserDto } from '@glim/contracts'
import { Bookmark, FolderPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { useCopy } from '../detail/copy.js'
import { referenceApi } from '../detail/reference-api.js'
import { useFeedback, useShortcut } from '../detail/reference-ui.js'

export interface FavoriteButtonProps {
  assetId: string
  userId?: string
  favorited?: boolean
  shortcut?: boolean
  onChange?: (favorited: boolean) => void
}

export function FavoriteButton({ assetId, userId, favorited, shortcut = true, onChange }: FavoriteButtonProps) {
  const { t } = useCopy()
  const { notify, feedback } = useFeedback()
  const [active, setActive] = useState(favorited ?? false)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [folders, setFolders] = useState<CollectionDto[]>()
  const [included, setIncluded] = useState(new Set<string>())
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (favorited !== undefined) { setActive(favorited); return }
    const controller = new AbortController()
    void referenceApi<CollectionDto[]>('collections?assetId=' + assetId, 'GET', undefined, controller.signal)
      .then(rows => { if (!controller.signal.aborted) setActive(rows.some(row => row.isFavorite)) })
      .catch(() => { /* Toggle is authoritative even if the initial state could not load. */ })
    return () => controller.abort()
  }, [assetId, favorited])
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const get = <T,>(path: string) => referenceApi<T>(path, 'GET', undefined, controller.signal)
    setFolders(undefined)
    setFailed(false)
    void Promise.all([get<CollectionDto[]>('collections'), get<CollectionDto[]>('collections?assetId=' + assetId),
      userId ?? get<UserDto>('auth/me').then(user => user.id)]).then(([all, current, owner]) => {
      if (controller.signal.aborted) return
      setFolders(all.filter(row => row.ownerId === owner && !row.isFavorite))
      setIncluded(new Set(current.map(row => row.id)))
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [assetId, userId, open])
  async function toggle() {
    if (busy) return
    setBusy(true)
    try {
      const result = await referenceApi<{ favorited: boolean }>('favorites/' + assetId + '/toggle', 'POST', {})
      setActive(result.favorited)
      onChange?.(result.favorited)
    } catch { notify(t('error')) } finally { setBusy(false) }
  }
  useShortcut('s', () => void toggle(), shortcut && !open, assetId)
  async function update(id: string) {
    const remove = included.has(id)
    setBusy(true)
    try {
      const path = 'collections/' + id + '/items'
      if (remove) await referenceApi(path + '/' + assetId, 'DELETE')
      else await referenceApi(path, 'POST', { assetId })
      const next = new Set(included)
      if (remove) next.delete(id)
      else next.add(id)
      setIncluded(next)
    } catch { notify(t('error')) } finally { setBusy(false) }
  }
  return <span className="ref-row" data-glim-reference={assetId}>
    <Button aria-keyshortcuts="S" aria-label={active ? t('unfavorite') : t('favorite')} data-glim-key="s"
      aria-pressed={active} disabled={busy} onClick={() => void toggle()}>
      <Bookmark fill={active ? 'currentColor' : 'none'} /><kbd>S</kbd>
    </Button>
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button aria-label={t('choose')} size="icon" />}><FolderPlus /></Popover.Trigger>
      <Popover.Portal><Popover.Positioner className="popover-positioner" sideOffset={8} align="end">
        <Popover.Popup className="menu ref-popover">
          <Popover.Title>{t('choose')}</Popover.Title>
          {failed ? <p role="alert">{t('error')}</p> : !folders ? <p>{t('loading')}</p> :
            !folders.length ? <p>{t('noFolders')}</p> : folders.map(folder => <label key={folder.id} className="menu-item">
              <input type="checkbox" disabled={busy} checked={included.has(folder.id)} onChange={() => void update(folder.id)} />
              {folder.name}
            </label>)}
        </Popover.Popup>
      </Popover.Positioner></Popover.Portal>
    </Popover.Root>
    {feedback}
  </span>
}
