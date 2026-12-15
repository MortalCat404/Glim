import type { CollectionDto } from '@glim/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useState } from 'react'
import { useBasket } from '../basket/basket-store.js'
import { CollectionPickerDialog } from '../collections/FavoriteButton.js'
import { isBookmark } from './AssetPreview.js'
import { AssetDetailDrawer } from './AssetDetailDrawer.js'
import { useQuickCopy } from './QuickCopyButton.js'
import { useCopy } from './copy.js'
import { referenceApi, type AssetDetail, type CollectionDetail } from './reference-api.js'
import { useFeedback } from './reference-ui.js'

// Matches the gallery's callbacks structurally, without a build dependency on the gallery track.
export function useReferenceActions(userId: string) {
  const { t } = useCopy()
  const queryClient = useQueryClient()
  const { feedback, notify } = useFeedback()
  const quick = useQuickCopy()
  const basket = useBasket()
  const [assetId, select] = useState<string>()
  const [pickerAssetId, setPickerAssetId] = useState<string>()
  const [favorites, setFavorites] = useState(new Set<string>())
  const [revision, refresh] = useState(0)
  const setUser = basket.setUser
  useLayoutEffect(() => { setUser(userId); select(undefined); setPickerAssetId(undefined); setFavorites(new Set()) }, [setUser, userId])
  useEffect(() => {
    const controller = new AbortController()
    const get = <T,>(path: string) => referenceApi<T>(path, 'GET', undefined, controller.signal)
    async function load() {
      const rows = await get<CollectionDto[]>('collections')
      const favorite = rows.find(row => row.isFavorite && row.ownerId === userId)
      const items = favorite ? (await get<CollectionDetail>('collections/' + favorite.id)).items : []
      if (!controller.signal.aborted) setFavorites(new Set(items.map(item => item.assetId)))
    }
    void load().catch(() => { if (!controller.signal.aborted) setFavorites(new Set()) })
    return () => controller.abort()
  }, [userId, revision])

  const basketIds = new Set(basket.items.map(item => item.assetId))
  async function onToggleBasket(id: string) {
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
  }
  async function onToggleFavorite(id: string) {
    try {
      const result = await referenceApi<{ favorited: boolean }>('favorites/' + encodeURIComponent(id) + '/toggle', 'POST', {})
      refresh(n => n + 1)
      void queryClient.invalidateQueries({ queryKey: ['collections'] })
      if (result.favorited) {
        notify(t('savedToFav'), { label: t('addToColl'), onClick: () => setPickerAssetId(id) })
      }
    } catch { notify(t('error')) }
  }
  return {
    actions: {
      basketIds,
      favoriteIds: favorites,
      onSelectAsset: select,
      onToggleBasket,
      onToggleFavorite,
      onOpenSavePopover: (id: string) => setPickerAssetId(id),
      onQuickCopy: (id: string) => void quick.run({ assetId: id }),
    },
    overlays: (
      <>
        {assetId && (
          <AssetDetailDrawer assetId={assetId} userId={userId}
            onArchived={() => void queryClient.invalidateQueries({ predicate: q => ['discover', 'search', 'inbox', 'collections'].includes(String(q.queryKey[0])) })}
            onClose={() => { select(undefined); refresh(n => n + 1) }} />
        )}
        {pickerAssetId && (
          <CollectionPickerDialog assetId={pickerAssetId} userId={userId}
            favorited={favorites.has(pickerAssetId)}
            onToggleFavorite={() => onToggleFavorite(pickerAssetId)}
            onClose={() => {
              setPickerAssetId(undefined)
              refresh(n => n + 1)
              void queryClient.invalidateQueries({ queryKey: ['collections'] })
            }} />
        )}
        {feedback}{quick.feedback}
      </>
    ),
  }
}
