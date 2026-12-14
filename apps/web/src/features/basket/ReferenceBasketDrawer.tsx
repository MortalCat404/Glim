import {
  SharePickResolutionSchema, type CollectionDto, type CompilePromptRequest,
} from '@glim/contracts'
import { BookmarkPlus, Link, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { useCopyAction } from '../detail/ClipboardCopyFallbackDialog.js'
import { useCopy } from '../detail/copy.js'
import { citeCopies, compile, referenceApi, usePromptPreview } from '../detail/reference-api.js'
import { ConflictWarnings, DimensionFields, ReferencePanel, TargetField, useShortcut } from '../detail/reference-ui.js'
import { basketStore, useBasket } from './basket-store.js'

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
  shortcut?: boolean
  onCollectionSaved?: (collection: CollectionDto) => void
}

export function ReferenceBasketDrawer({ userId, open, onOpenChange, onClose, shortcut = true, onCollectionSaved }: ReferenceBasketDrawerProps) {
  const { t } = useCopy()
  const [internal, setInternal] = useState(false)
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
  return <ReferencePanel title={t('basket')} onClose={() => show(false)}>
    {failed && <p role="alert">{t('error')}</p>}
    {filteredCount > 0 && <p role="status">{t('filtered')} · {filteredCount}</p>}
    <BasketContents onCollectionSaved={onCollectionSaved} />
  </ReferencePanel>
}

function BasketContents({ onCollectionSaved }: { onCollectionSaved: ReferenceBasketDrawerProps['onCollectionSaved'] }) {
  const { t, locale } = useCopy()
  const basket = useBasket()
  const [name, setName] = useState<string>()
  const [busy, setBusy] = useState(false)
  const { copyText, feedback, notify } = useCopyAction()
  const input: CompilePromptRequest = {
    purpose: t('defaultPurpose'), target: basket.target, locale,
    ...(basket.taskDescription.trim() ? { taskDescription: basket.taskDescription.trim() } : {}),
    items: basket.items.map(({ assetId, annotationIds, borrow, doNotBorrow }) => ({ assetId, annotationIds, borrow, doNotBorrow })),
  }
  const preview = usePromptPreview(input.items.length ? input : null)
  async function copyCombined() {
    setBusy(true)
    try {
      const result = await compile(input)
      await copyText(result.prompt, t('copied') + basket.items.map(item => item.code).join(', '),
        () => citeCopies(input, 'WEB_BASKET'))
    } catch { notify(t('error')) } finally { setBusy(false) }
  }
  async function save() {
    if (!name?.trim()) return
    setBusy(true)
    try {
      const collection = await referenceApi<CollectionDto>('collections', 'POST', { name: name.trim() })
      const results = await Promise.allSettled(basket.items.map(({ assetId }, sortOrder) =>
        referenceApi('collections/' + collection.id + '/items', 'POST', { assetId, sortOrder })))
      const itemCount = results.filter(row => row.status === 'fulfilled').length
      notify(itemCount === results.length ? t('saved') : t('partial'))
      setName(undefined)
      onCollectionSaved?.({ ...collection, itemCount })
    } catch { notify(t('error')) } finally { setBusy(false) }
  }
  if (!basket.items.length) return <p className="ref-empty">{t('empty')}</p>
  return <>
    <div className="ref-row ref-split"><strong>{basket.items.length} / 20</strong>
      <Button variant="ghost" size="sm" onClick={basket.clear}>{t('clear')}</Button>
    </div>
    <ConflictWarnings warnings={preview?.result?.warnings ?? []}
      inspiration={basket.items.some(item => item.licenseType === 'EXTERNAL_INSPIRATION')} />
    <div className="ref-stack ref-list">
      {basket.items.map(item => <div key={item.assetId} className="ref-row">
        <details className="ref-grow">
          <summary><strong>{item.code}</strong> · {item.borrow?.map(slug => t(slug)).join(' / ') ?? t('automatic')}</summary>
          <DimensionFields item={item} auto onChange={value => basket.add({ ...item, ...value })} />
        </details>
        <Button variant="ghost" size="icon" aria-label={t('remove') + ' ' + item.code}
          onClick={() => basket.remove(item.assetId)}><Trash2 /></Button>
      </div>)}
    </div>
    <label className="field">{t('task')}
      <textarea className="ref-textarea" rows={3} value={basket.taskDescription}
        onChange={e => basket.setTaskDescription(e.target.value)} />
    </label>
    <TargetField value={basket.target} onChange={basket.setTarget} />
    {preview?.error ? <p role="alert">{t('unavailable')}</p> :
      <details><summary>{t('preview')}</summary><pre className="ref-preview">{preview?.result?.prompt ?? t('compiling')}</pre></details>}
    <div className="ref-row">
      <Button disabled={busy} variant="primary" onClick={() => void copyCombined()}>{t('combined')}</Button>
      <Button onClick={() => void copyText(location.origin + '/library?pick=' + basket.items.map(item => item.code).join(','), t('linkCopied'))}>
        <Link />{t('shareLink')}
      </Button>
      <Button onClick={() => setName('')}><BookmarkPlus />{t('saveAs')}</Button>
    </div>
    {name !== undefined && <form className="ref-row" onSubmit={e => { e.preventDefault(); void save() }}>
      <input className="input ref-grow" required placeholder={t('name')} aria-label={t('name')} value={name} onChange={e => setName(e.target.value)} />
      <Button type="submit" disabled={!name.trim() || busy}>{t('save')}</Button>
      <Button variant="ghost" onClick={() => setName(undefined)}>{t('cancel')}</Button>
    </form>}
    {feedback}
  </>
}
