import {
  SharePickResolutionSchema, type CollectionDto, type CompilePromptRequest,
} from '@glim/contracts'
import { ArrowUpRight, BookmarkPlus, Link, MousePointerClick, ShoppingBasket, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { flashCopyButton, GlimCopyIcon } from '../../components/ui/GlimCopyIcon.js'
import { useLocale } from '../../i18n/locale.js'
import { mediaLabels } from '../../layouts/navigation.js'
import { LicenseBadge } from '../../components/ui/LicenseBadge.js'
import { useCopyAction } from '../detail/ClipboardCopyFallbackDialog.js'
import { useCopy } from '../detail/copy.js'
import { citeCopies, compile, referenceApi, usePromptPreview } from '../detail/reference-api.js'
import {
  ConflictWarnings, DimensionFields, ReferencePanel, resolveDoNotBorrow, TargetField, useShortcut,
} from '../detail/reference-ui.js'
import { basketStore, useBasket, type BasketItem } from './basket-store.js'

export function useSharePickHydration(onOpen?: () => void, userId?: string) {
  const [filteredCount, setCount] = useState(0)
  const [failed, setFailed] = useState(false)
  const open = useRef(onOpen)
  useLayoutEffect(() => { open.current = onOpen })
  useEffect(() => {
    const controller = new AbortController()
    const url = new URL(location.href)
    const pick = url.searchParams.get('pick')
    if (pick === null) return
    void referenceApi('picks/resolve?pick=' + encodeURIComponent(pick), 'GET', undefined, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return
        const result = SharePickResolutionSchema.parse(data)
        basketStore.replace(result.items)
        setCount(result.filteredCount)
        setFailed(false)
        url.searchParams.delete('pick')
        if (location.pathname === url.pathname && new URL(location.href).searchParams.get('pick') === pick) {
          history.replaceState(history.state, '', url)
        }
        open.current?.()
      }).catch(() => {
        if (controller.signal.aborted) return
        setFailed(true)
        open.current?.()
      })
    return () => controller.abort()
  }, [userId])
  return { filteredCount, failed }
}

export interface ReferenceBasketDrawerProps {
  userId?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onClose?: () => void
  onOpenAsset?: (assetId: string) => void
  shortcut?: boolean
  onCollectionSaved?: (collection: CollectionDto) => void
}

export function ReferenceBasketDrawer({
  userId, open, onOpenChange, onClose, onOpenAsset, shortcut = true, onCollectionSaved,
}: ReferenceBasketDrawerProps) {
  const { t, locale } = useCopy()
  const basket = useBasket()
  const [internal, setInternal] = useState(false)
  const [saveName, setSaveName] = useState<string>()
  const [saveShared, setSaveShared] = useState(true)
  const [busy, setBusy] = useState(false)
  const copyBtnRef = useRef<HTMLButtonElement>(null)
  const { copyText, feedback, notify } = useCopyAction()
  const visible = open ?? internal
  function show(next: boolean) {
    setInternal(next)
    onOpenChange?.(next)
    if (!next) onClose?.()
  }
  useLayoutEffect(() => { if (userId) basketStore.setUser(userId) }, [userId])
  const { filteredCount, failed } = useSharePickHydration(() => show(true), userId)
  useShortcut('b', () => show(!visible), shortcut && (open === undefined || !!onOpenChange))
  if (!visible) return null

  const input: CompilePromptRequest = {
    purpose: t('defaultPurpose'), target: basket.target, locale,
    ...(basket.taskDescription.trim() ? { taskDescription: basket.taskDescription.trim() } : {}),
    items: basket.items.map(({ assetId, annotationIds, borrow, doNotBorrow }) => ({
      assetId,
      ...(annotationIds ? { annotationIds } : {}),
      ...(borrow ? { borrow } : {}),
      ...(resolveDoNotBorrow(doNotBorrow, locale) ? { doNotBorrow: resolveDoNotBorrow(doNotBorrow, locale) } : {}),
    })),
  }
  const origin = typeof location === 'undefined' ? '' : location.origin
  const shareableItems = basket.items.filter(item => item.licenseType !== 'CONFIDENTIAL')
  const excludedConfidentialCount = basket.items.length - shareableItems.length
  const shareUrl = shareableItems.length
    ? `${origin}/library?pick=${shareableItems.map(item => item.code).join(',')}`
    : ''

  async function copyCombined() {
    setBusy(true)
    try {
      const result = await compile(input)
      await copyText(result.prompt, t('copied') + basket.items.map(item => item.code).join(', '), async () => {
        flashCopyButton(copyBtnRef.current, t('copiedPromptShort'))
        await citeCopies(input, 'WEB_BASKET')
      })
    } catch { notify(t('error')) } finally { setBusy(false) }
  }

  async function saveAsCollection() {
    if (!saveName?.trim()) return
    setBusy(true)
    try {
      const collection = await referenceApi<CollectionDto>('collections', 'POST', {
        name: saveName.trim(), isShared: saveShared,
      })
      const results = await Promise.allSettled(basket.items.map(({ assetId }, sortOrder) =>
        referenceApi('collections/' + collection.id + '/items', 'POST', { assetId, sortOrder })))
      const itemCount = results.filter(row => row.status === 'fulfilled').length
      notify(itemCount === results.length ? t('saved') : t('partial'))
      setSaveName(undefined)
      onCollectionSaved?.({ ...collection, itemCount })
    } catch { notify(t('error')) } finally { setBusy(false) }
  }

  function removeItem(item: BasketItem) {
    basket.remove(item.assetId)
    notify(`${t('removed')} · ${item.code}`, {
      label: t('undo'),
      onClick: () => basketStore.add(item),
    })
  }

  const footer = basket.items.length > 0 ? (
    <>
      <div className="ref-row">
        <Button ref={copyBtnRef} className="ref-grow glim-cp-btn" data-cp-done={t('copiedPromptShort')} disabled={busy} variant="primary" onClick={() => void copyCombined()}>
          <GlimCopyIcon /><span className="cp-lbl">{t('combined')}</span>
        </Button>
        <Button onClick={() => {
          const defaultName = basket.taskDescription.trim() ? `${basket.taskDescription.trim().slice(0, 24)} · ${locale === 'en' ? 'Ref' : '参考'}` : ''
          setSaveShared(true)
          setSaveName(defaultName)
        }}>
          <BookmarkPlus />{t('saveAs')}
        </Button>
      </div>
      {saveName !== undefined && (
        <form className="ref-stack" style={{ gap: 8 }} onSubmit={e => { e.preventDefault(); void saveAsCollection() }}>
          <div className="ref-row">
            <input className="input ref-grow" required placeholder={t('name')} aria-label={t('name')}
              value={saveName} onChange={e => setSaveName(e.target.value)} />
            <Button type="submit" size="sm" disabled={!saveName.trim() || busy}>{t('save')}</Button>
            <Button variant="ghost" size="sm" onClick={() => setSaveName(undefined)}>{t('cancel')}</Button>
          </div>
          <label className="ref-row" style={{ fontSize: 12.5, color: 'var(--text-2)', cursor: 'pointer' }}>
            <input type="checkbox" checked={saveShared} onChange={e => setSaveShared(e.target.checked)} />
            {t('share')}
          </label>
        </form>
      )}
      {shareUrl ? (
        <div className="share-line">
          <span title={shareUrl}>{shareUrl}</span>
          <Button size="sm" variant="ghost" onClick={() => void copyText(shareUrl, t('linkCopied'))}>
            <Link />{t('shareLink')}
          </Button>
        </div>
      ) : null}
      <span className="share-hint">
        {excludedConfidentialCount > 0
          ? (locale === 'en'
            ? `${excludedConfidentialCount} confidential reference(s) excluded from share link.`
            : `已自动从分享链接中排除 ${excludedConfidentialCount} 条保密素材。`)
          : t('shareHint')}
      </span>
    </>
  ) : undefined

  return (
    <ReferencePanel variant="drawer"
      title={`${t('basket')}${basket.items.length ? ` (${basket.items.length})` : ''}`}
      subtitle={t('basketSub')}
      footer={footer}
      onClose={() => show(false)}>
      {failed && <p role="alert">{t('error')}</p>}
      {filteredCount > 0 && <p role="status">{t('filtered')} · {filteredCount}</p>}
      <BasketContents input={input} onOpenAsset={onOpenAsset} onRemove={removeItem} />
      {feedback}
    </ReferencePanel>
  )
}

function BasketContents({
  input, onOpenAsset, onRemove,
}: {
  input: CompilePromptRequest
  onOpenAsset?: ((assetId: string) => void) | undefined
  onRemove: (item: BasketItem) => void
}) {
  const { t } = useCopy()
  const { t: label } = useLocale()
  const basket = useBasket()
  const preview = usePromptPreview(input.items.length ? input : null)

  if (!basket.items.length) {
    return (
      <div className="basket-empty">
        <ShoppingBasket />
        <strong>{t('empty')}</strong>
        <p>{t('emptyHint')}</p>
      </div>
    )
  }

  return (
    <>
      <div className="basket-top-grid">
        <label className="field">{t('task')}
          <input className="input" placeholder={t('taskPlaceholder')} value={basket.taskDescription}
            onChange={e => basket.setTaskDescription(e.target.value)} />
        </label>
        <TargetField value={basket.target} onChange={basket.setTarget} />
      </div>

      <div className="ref-row ref-split">
        <strong style={{ fontSize: 13 }}>{basket.items.length} / 20</strong>
        <Button variant="ghost" size="sm" onClick={basket.clear}>{t('clear')}</Button>
      </div>

      <ConflictWarnings items={basket.items} warnings={preview?.result?.warnings ?? []}
        inspiration={basket.items.some(item => item.licenseType === 'EXTERNAL_INSPIRATION')} />

      <div className="ref-stack">
        {basket.items.map((item, idx) => {
          const title = item.title?.trim()
          const hasTitle = !!title && title !== item.code
          const meta = [hasTitle && item.code, item.mediaType && label(mediaLabels[item.mediaType])].filter(Boolean)
          return <article key={item.assetId} className="bitem">
            <div className="bitem-head">
              <span className="bitem-num">{idx + 1}</span>
              {item.mediaType === 'UI_MOTION' ? (
                <div className="bitem-thumb bitem-motion" aria-hidden="true"><MousePointerClick /></div>
              ) : item.currentVersion && (
                <div className="bitem-thumb">
                  <img src={`/media/${encodeURIComponent(item.assetId)}/thumb_480/${item.currentVersion}`}
                    alt="" loading="lazy" />
                </div>
              )}
              <div className="bitem-info">
                <span className="bitem-title">{hasTitle ? title : item.code}</span>
                <div className="bitem-meta">
                  {meta.length > 0 && <span>{meta.join(' · ')}</span>}
                  {item.segmentLabel && <span className="bitem-seg">{item.segmentLabel}</span>}
                  {item.licenseType && <LicenseBadge license={item.licenseType} />}
                </div>
              </div>
              {onOpenAsset && (
                <Button variant="ghost" size="icon" aria-label={`${t('openAsset')} ${item.code}`}
                  onClick={() => onOpenAsset(item.assetId)}><ArrowUpRight /></Button>
              )}
              <Button variant="ghost" size="icon" aria-label={`${t('remove')} ${item.code}`}
                onClick={() => onRemove(item)}><Trash2 /></Button>
            </div>
            <details>
              <summary>{item.borrow?.map(slug => t(slug)).join(' / ') || t('automatic')}</summary>
              <DimensionFields item={item} auto onChange={value => basket.add({ ...item, ...value })} />
            </details>
          </article>
        })}
      </div>

      {preview?.error ? <p role="alert">{t('unavailable')}</p> : (
        <details>
          <summary>{t('combinedPreview')}</summary>
          <pre className="ref-preview">{preview?.result?.prompt ?? t('compiling')}</pre>
        </details>
      )}
    </>
  )
}
