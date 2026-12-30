import { Popover } from '@base-ui/react/popover'
import type { CollectionDto, UserDto } from '@glim/contracts'
import { QueryClientContext } from '@tanstack/react-query'
import { Check, FolderPlus } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import {
  FavCollectionIcon,
  GlimBookmarkButton,
  launchGlimSpark,
  triggerFavSidebarCatch,
} from '../../components/ui/GlimBookmarkButton.js'
import { useCopy } from '../detail/copy.js'
import { referenceApi } from '../detail/reference-api.js'
import { ReferencePanel, useFeedback, useShortcut } from '../detail/reference-ui.js'

export interface FavoriteButtonProps {
  assetId: string
  userId?: string | undefined
  favorited?: boolean
  shortcut?: boolean
  unified?: boolean
  onChange?: (favorited: boolean) => void
}

function CollectionPickerBody({
  assetId, userId, favorited, onToggleFavorite, onSynced,
}: {
  assetId: string
  userId?: string | undefined
  favorited: boolean
  onToggleFavorite: () => Promise<void>
  onSynced?: (count: number) => void
}) {
  const { t } = useCopy()
  const { notify } = useFeedback()
  const queryClient = useContext(QueryClientContext)
  const [folders, setFolders] = useState<CollectionDto[]>()
  const [included, setIncluded] = useState(new Set<string>())
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [newName, setNewName] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const get = <T,>(path: string) => referenceApi<T>(path, 'GET', undefined, controller.signal)
    setFolders(undefined)
    setFailed(false)
    void Promise.all([
      get<CollectionDto[]>('collections'),
      get<CollectionDto[]>('collections?assetId=' + encodeURIComponent(assetId)),
      userId ? Promise.resolve(userId) : get<UserDto>('auth/me').then(user => user.id),
    ]).then(([all, current, owner]) => {
      if (controller.signal.aborted) return
      const editable = all.filter(row => row.ownerId === owner && !row.isFavorite)
      const inIds = new Set(current.filter(row => !row.isFavorite).map(row => row.id))
      setFolders(editable)
      setIncluded(inIds)
      onSynced?.(inIds.size + (current.some(row => row.isFavorite) ? 1 : 0))
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [assetId, userId])

  async function toggleFolder(id: string) {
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
      setFolders(prev => prev?.map(f => f.id === id ? { ...f, itemCount: Math.max(0, f.itemCount + (remove ? -1 : 1)) } : f))
      onSynced?.(next.size + (favorited ? 1 : 0))
      void queryClient?.invalidateQueries({ queryKey: ['collections'] })
      void queryClient?.invalidateQueries({ queryKey: ['collection'] })
    } catch { notify(t('error')) } finally { setBusy(false) }
  }

  async function createAndAdd() {
    const trimmed = newName.trim()
    if (!trimmed || busy) return
    setBusy(true)
    try {
      const created = await referenceApi<CollectionDto>('collections', 'POST', { name: trimmed, isShared: true })
      await referenceApi('collections/' + created.id + '/items', 'POST', { assetId })
      const next = new Set(included)
      next.add(created.id)
      setIncluded(next)
      setFolders(prev => [{ ...created, itemCount: 1 }, ...(prev ?? [])])
      setNewName('')
      onSynced?.(next.size + (favorited ? 1 : 0))
      void queryClient?.invalidateQueries({ queryKey: ['collections'] })
      void queryClient?.invalidateQueries({ queryKey: ['collection'] })
      notify(t('saved'))
    } catch { notify(t('error')) } finally { setBusy(false) }
  }

  const totalSelected = included.size + (favorited ? 1 : 0)
  return (
    <>
      <div className="sp-head">
        <span className="sp-head-l">
          <FavCollectionIcon hasSaved={totalSelected > 0} />
          <span>{t('choose')}</span>
        </span>
        <span>{totalSelected} {t('selectedCount')}</span>
      </div>
      <label className={favorited ? 'sp-row fav on' : 'sp-row fav'}>
        <input className="sp-native-check" type="checkbox" disabled={busy} checked={favorited}
          onChange={() => void onToggleFavorite()} />
        <span className="sp-box" aria-hidden="true"><Check /></span>
        <span className="sp-name">{t('favorites')}</span>
        <span className="sp-cnt">{t('onlyMe')}</span>
      </label>
      {failed ? <p role="alert">{t('error')}</p> : !folders ? <p className="sp-head">{t('loading')}</p>
        : !folders.length ? <p className="sp-head">{t('noFolders')}</p>
        : folders.map(folder => {
          const on = included.has(folder.id)
          return (
            <label key={folder.id} className={on ? 'sp-row on' : 'sp-row'}>
              <input className="sp-native-check" type="checkbox" disabled={busy} checked={on}
                onChange={() => void toggleFolder(folder.id)} />
              <span className="sp-box" aria-hidden="true"><Check /></span>
              <span className="sp-name">{folder.name}</span>
              <span className="sp-cnt">{folder.itemCount}</span>
            </label>
          )
        })}
      <form className="sp-new" onSubmit={event => { event.preventDefault(); void createAndAdd() }}>
        <input className="input" value={newName} placeholder={t('newCollPlaceholder')}
          aria-label={t('newCollPlaceholder')} onChange={e => setNewName(e.target.value)} />
        <Button type="submit" variant="primary" size="sm" disabled={busy || !newName.trim()}>{t('createShort')}</Button>
      </form>
    </>
  )
}

export function CollectionPickerDialog({
  assetId, userId, anchor, favorited, onToggleFavorite, onClose,
}: {
  assetId: string
  userId?: string | undefined
  anchor?: HTMLElement | null | undefined
  favorited: boolean
  onToggleFavorite: () => Promise<void>
  onClose: () => void
}) {
  const { t } = useCopy()
  if (anchor && anchor.isConnected) {
    return (
      <Popover.Root open onOpenChange={open => { if (!open) onClose() }}>
        <Popover.Portal>
          <Popover.Positioner className="popover-positioner" anchor={anchor} side="bottom" align="end" sideOffset={8}>
            <Popover.Popup className="menu ref-popover save-pop">
              <CollectionPickerBody assetId={assetId} userId={userId} favorited={favorited} onToggleFavorite={onToggleFavorite} />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    )
  }
  return (
    <ReferencePanel compact title={t('choose')} onClose={onClose}>
      <CollectionPickerBody assetId={assetId} userId={userId} favorited={favorited} onToggleFavorite={onToggleFavorite} />
    </ReferencePanel>
  )
}

export function FavoriteButton({ assetId, userId, favorited, shortcut = true, unified = false, onChange }: FavoriteButtonProps) {
  const { t } = useCopy()
  const { notify } = useFeedback()
  const queryClient = useContext(QueryClientContext)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [active, setActive] = useState(favorited ?? false)
  const [totalSaved, setTotalSaved] = useState(favorited ? 1 : 0)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (favorited !== undefined) { setActive(favorited); return }
    const controller = new AbortController()
    void referenceApi<CollectionDto[]>('collections?assetId=' + encodeURIComponent(assetId), 'GET', undefined, controller.signal)
      .then(rows => {
        if (controller.signal.aborted) return
        setActive(rows.some(row => row.isFavorite))
        setTotalSaved(rows.length)
      })
      .catch(() => { /* Toggle is authoritative even if the initial state could not load. */ })
    return () => controller.abort()
  }, [assetId, favorited])

  async function toggleFavorite(fromKeyboard = false) {
    if (busy) return
    setBusy(true)
    try {
      const result = await referenceApi<{ favorited: boolean }>('favorites/' + encodeURIComponent(assetId) + '/toggle', 'POST', {})
      setActive(result.favorited)
      setTotalSaved(prev => result.favorited ? Math.max(1, prev + 1) : Math.max(0, prev - 1))
      onChange?.(result.favorited)
      void queryClient?.invalidateQueries({ queryKey: ['collections'] })
      void queryClient?.invalidateQueries({ queryKey: ['collection'] })
      if (result.favorited) {
        if (!fromKeyboard && triggerRef.current) {
          setTimeout(() => launchGlimSpark(triggerRef.current, triggerFavSidebarCatch), 55)
        } else {
          triggerFavSidebarCatch()
        }
        if (!open) {
          notify(t('savedToFav'), { label: t('addToColl'), onClick: () => setOpen(true) })
        }
      } else {
        notify(t('removedFromFav'))
      }
    } catch { notify(t('error')) } finally { setBusy(false) }
  }

  useShortcut('s', () => { void toggleFavorite(true) }, shortcut && !open, assetId)

  if (unified) {
    const folderCount = Math.max(0, totalSaved - (active ? 1 : 0))
    const label = active
      ? `${t('unfavorite')}${folderCount > 0 ? ` · ${totalSaved}` : ''}`
      : t('favorite')
    return (
      <span className="ref-row" data-glim-reference={assetId}>
        <GlimBookmarkButton
          ref={triggerRef}
          variant="detail"
          saved={active}
          label={label}
          aria-keyshortcuts="S"
          data-glim-key="s"
          disabled={busy}
          onClick={() => void toggleFavorite(false)}
        />
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger render={
            <Button size="icon" variant="ghost" className="dhead-more" aria-label={t('choose')} title={t('choose')} />
          }><FolderPlus /></Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner className="popover-positioner" sideOffset={8} align="end">
              <Popover.Popup className="menu ref-popover save-pop">
                <CollectionPickerBody assetId={assetId} userId={userId} favorited={active}
                  onToggleFavorite={() => toggleFavorite(false)} onSynced={setTotalSaved} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </span>
    )
  }

  return (
    <span className="ref-row" data-glim-reference={assetId}>
      <GlimBookmarkButton
        ref={triggerRef}
        variant="icon"
        saved={active}
        aria-keyshortcuts="S"
        aria-label={active ? t('unfavorite') : t('favorite')}
        data-glim-key="s"
        disabled={busy}
        onClick={() => void toggleFavorite(false)}
      />
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger render={<Button aria-label={t('choose')} size="icon" />}><FolderPlus /></Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="popover-positioner" sideOffset={8} align="end">
            <Popover.Popup className="menu ref-popover save-pop">
              <CollectionPickerBody assetId={assetId} userId={userId} favorited={active}
                onToggleFavorite={() => toggleFavorite(false)} onSynced={setTotalSaved} />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </span>
  )
}
