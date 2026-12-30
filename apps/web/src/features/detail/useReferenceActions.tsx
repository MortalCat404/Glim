import type { CollectionDto } from '@glim/contracts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { launchGlimSpark, triggerFavSidebarCatch } from '../../components/ui/GlimBookmarkButton.js'
import { flashCopyButton } from '../../components/ui/GlimCopyIcon.js'
import { useBasket } from '../basket/basket-store.js'
import { CollectionPickerDialog } from '../collections/FavoriteButton.js'
import { isBookmark } from './AssetPreview.js'
import { AssetDetailDrawer, type DetailNavItem } from './AssetDetailDrawer.js'
import { useQuickCopy } from './QuickCopyButton.js'
import { useCopy } from './copy.js'
import { referenceApi, type AssetDetail, type CollectionDetail } from './reference-api.js'
import { useFeedback } from './reference-ui.js'

// Card handlers stay stable while toasts, clipboard state and overlays change.
function useAssetAction<A extends unknown[], T>(handler: (...args: A) => T) {
  const latest = useRef(handler)
  useLayoutEffect(() => { latest.current = handler })
  return useCallback((...args: A) => latest.current(...args), [])
}

const EMPTY_FAVORITES: ReadonlySet<string> = new Set()

// Matches the gallery's callbacks structurally, without a build dependency on the gallery track.
export function useReferenceActions(userId: string) {
  const { t } = useCopy()
  const queryClient = useQueryClient()
  const { notify } = useFeedback()
  const quick = useQuickCopy()
  const basket = useBasket()
  const [assetId, select] = useState<string>()
  const [pickerState, setPickerState] = useState<{ assetId: string; anchor: HTMLElement | null }>()
  const [navItems, setNavItems] = useState<readonly DetailNavItem[]>([])
  const onReachEndRef = useRef<(() => void) | undefined>(undefined)
  const setUser = basket.setUser
  const favKey = useMemo(() => ['collections', 'favorite-ids', userId] as const, [userId])

  const setNavList = useCallback((items: readonly DetailNavItem[], onReachEnd?: () => void) => {
    onReachEndRef.current = onReachEnd
    setNavItems(prev => (
      prev.length === items.length && prev.every((row, i) => row.id === items[i]?.id && row.title === items[i]?.title)
        ? prev
        : items
    ))
  }, [])

  useLayoutEffect(() => {
    setUser(userId)
    select(undefined)
    setPickerState(undefined)
  }, [setUser, userId])

  const favoritesQuery = useQuery({
    queryKey: favKey,
    queryFn: async ({ signal }) => {
      const get = <T,>(path: string) => referenceApi<T>(path, 'GET', undefined, signal)
      const rows = await get<CollectionDto[]>('collections')
      const favorite = rows.find(row => row.isFavorite && row.ownerId === userId)
      const items = favorite ? (await get<CollectionDetail>('collections/' + favorite.id)).items : []
      return items.map(item => item.assetId)
    },
    staleTime: 30_000,
    retry: false,
  })

  const favorites = useMemo(
    () => (favoritesQuery.data?.length ? new Set(favoritesQuery.data) : EMPTY_FAVORITES),
    [favoritesQuery.data],
  )

  const syncFavoriteId = useCallback((id: string, favorited: boolean) => {
    queryClient.setQueryData<string[]>(favKey, prev => {
      const next = new Set(prev ?? [])
      if (favorited) next.add(id)
      else next.delete(id)
      return [...next]
    })
  }, [favKey, queryClient])

  const basketIds = useMemo(() => new Set(basket.items.map(item => item.assetId)), [basket.items])
  const onToggleBasket = useAssetAction(async (id: string) => {
    if (basketIds.has(id)) { basket.remove(id); return }
    try {
      const { asset, capabilities } = await referenceApi<AssetDetail>('assets/' + encodeURIComponent(id))
      if (!capabilities.canExportPrompt) { notify(t('blocked')); return }
      const added = basket.add({
        assetId: id,
        code: asset.code,
        licenseType: asset.licenseType,
        title: asset.title,
        mediaType: asset.mediaType,
        currentVersion: isBookmark(asset) ? undefined : asset.currentVersion,
      })
      notify(added ? t('added') : t('full'))
    } catch { notify(t('unavailable')) }
  })
  const onToggleFavorite = useAssetAction(async (id: string, _asset?: unknown, anchor?: HTMLElement | null) => {
    try {
      const result = await referenceApi<{ favorited: boolean }>('favorites/' + encodeURIComponent(id) + '/toggle', 'POST', {})
      syncFavoriteId(id, result.favorited)
      void queryClient.invalidateQueries({ queryKey: ['collections'] })
      void queryClient.invalidateQueries({ queryKey: ['collection'] })
      if (result.favorited) {
        if (anchor) setTimeout(() => launchGlimSpark(anchor, triggerFavSidebarCatch), 55)
        else triggerFavSidebarCatch()
        notify(t('savedToFav'), { label: t('addToColl'), onClick: () => setPickerState({ assetId: id, anchor: null }) })
      } else {
        notify(t('removedFromFav'))
      }
    } catch { notify(t('error')) }
  })
  const onOpenSavePopover = useAssetAction((id: string, anchor: HTMLElement | null) => {
    setPickerState({ assetId: id, anchor })
  })
  const onQuickCopy = useAssetAction((id: string, _asset?: unknown, anchor?: HTMLElement | null) => {
    void quick.run({
      assetId: id,
      onCopied: () => flashCopyButton(anchor, t('copiedShort')),
    })
  })
  const actions = useMemo(() => ({
    basketIds,
    favoriteIds: favorites,
    onSelectAsset: select,
    onToggleBasket,
    onToggleFavorite,
    onOpenSavePopover,
    onQuickCopy,
  }), [basketIds, favorites, onToggleBasket, onToggleFavorite, onOpenSavePopover, onQuickCopy])
  return {
    actions,
    setNavList,
    overlays: (
      <>
        {assetId && (
          <AssetDetailDrawer assetId={assetId} userId={userId}
            navItems={navItems}
            onReachNavEnd={() => onReachEndRef.current?.()}
            onFavoriteChange={syncFavoriteId}
            onArchived={() => void queryClient.invalidateQueries({ predicate: q => ['discover', 'search', 'inbox', 'collections', 'collection'].includes(String(q.queryKey[0])) })}
            onClose={() => {
              select(undefined)
              void queryClient.invalidateQueries({ queryKey: ['collections'] })
            }} />
        )}
        {pickerState && (
          <CollectionPickerDialog assetId={pickerState.assetId} userId={userId}
            anchor={pickerState.anchor}
            favorited={favorites.has(pickerState.assetId)}
            onToggleFavorite={() => onToggleFavorite(pickerState.assetId)}
            onClose={() => {
              setPickerState(undefined)
              void queryClient.invalidateQueries({ queryKey: ['collections'] })
              void queryClient.invalidateQueries({ queryKey: ['collection'] })
            }} />
        )}
        {quick.feedback}
      </>
    ),
  }
}
