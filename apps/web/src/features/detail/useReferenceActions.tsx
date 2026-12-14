import type { CollectionDto } from '@glim/contracts'
import { useEffect, useLayoutEffect, useState } from 'react'
import { useBasket } from '../basket/basket-store.js'
import { AssetDetailDrawer } from './AssetDetailDrawer.js'
import { useQuickCopy } from './QuickCopyButton.js'
import { useCopy } from './copy.js'
import { referenceApi, type AssetDetail, type CollectionDetail } from './reference-api.js'
import { useFeedback } from './reference-ui.js'

// Matches the gallery's callbacks structurally, without a build dependency on the gallery track.
export function useReferenceActions(userId: string) {
  const { t } = useCopy()
  const { feedback, notify } = useFeedback()
  const quick = useQuickCopy()
  const basket = useBasket()
  const [assetId, select] = useState<string>()
  const [favorites, setFavorites] = useState(new Set<string>())
  const [revision, refresh] = useState(0)
  const setUser = basket.setUser
  useLayoutEffect(() => { setUser(userId); select(undefined); setFavorites(new Set()) }, [setUser, userId])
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
      const added = basket.add({ assetId: id, code: asset.code, licenseType: asset.licenseType })
      notify(added ? t('added') : t('full'))
    } catch { notify(t('unavailable')) }
  }
  async function onToggleFavorite(id: string) {
    try {
      await referenceApi('favorites/' + encodeURIComponent(id) + '/toggle', 'POST', {})
      refresh(n => n + 1)
    } catch { notify(t('error')) }
  }
  return {
    actions: {
      basketIds, favoriteIds: favorites, onSelectAsset: select, onToggleBasket, onToggleFavorite,
      onQuickCopy: (id: string) => void quick.run({ assetId: id }),
    },
    overlays: <>
      {assetId && <AssetDetailDrawer assetId={assetId} onClose={() => { select(undefined); refresh(n => n + 1) }} />}
      {feedback}{quick.feedback}
    </>,
  }
}
