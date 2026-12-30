import type { AssetDto, TechniqueDto } from '@glim/contracts'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Award, Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { Input } from '../../components/ui/Input.js'
import { useToast } from '../../components/ui/Toast.js'
import { useLocale } from '../../i18n/locale.js'
import { filterTechniques } from '../search/useTaxonomySnapshot.js'
import { invalidateDiscovery } from '../search/useDomainEventsInvalidation.js'
import { canPromoteAsDemo, taxonomyApi } from './api.js'
import { useTaxonomyCopy } from './copy.js'
import './taxonomy.css'

export interface PromoteDemoDialogProps {
  open: boolean
  asset: Pick<AssetDto, 'id' | 'code' | 'title' | 'mediaType' | 'currentVersion' | 'status' | 'spaceType' | 'licenseType'>
  techniques: readonly TechniqueDto[]
  annotatedTechniqueIds?: readonly string[]
  onClose: () => void
}

export function PromoteDemoDialog({
  open,
  asset,
  techniques,
  annotatedTechniqueIds = [],
  onClose,
}: PromoteDemoDialogProps) {
  const { locale, t } = useLocale()
  const c = useTaxonomyCopy()
  const notify = useToast()
  const client = useQueryClient()
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(() => annotatedTechniqueIds[0] ?? '')
  const eligible = canPromoteAsDemo(asset)

  const activeList = useMemo(() => {
    const active = techniques.filter(item => item.status === 'ACTIVE')
    return query.trim() ? filterTechniques(active, query) : active
  }, [techniques, query])

  const annotatedSet = useMemo(() => new Set(annotatedTechniqueIds), [annotatedTechniqueIds])
  const annotatedList = activeList.filter(item => annotatedSet.has(item.id))
  const otherList = activeList.filter(item => !annotatedSet.has(item.id))

  const mutation = useMutation({
    mutationFn: (techniqueId: string) => taxonomyApi.setDemo(techniqueId, { assetId: asset.id }),
    onSuccess: updated => {
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
      void client.invalidateQueries({ queryKey: ['technique', updated.id] })
      notify({ text: c.promoteDemoDone(locale === 'en' ? updated.nameEn : updated.nameZh) })
      onClose()
    },
  })

  const renderGroup = (title: string, items: TechniqueDto[]) => {
    if (!items.length) return null
    return (
      <div className="tx-section">
        <div className="tx-section-head"><strong>{title}</strong></div>
        <div className="tx-demo-list">
          {items.slice(0, 30).map(tech => (
            <button
              key={tech.id}
              type="button"
              className="tx-demo-opt"
              aria-pressed={selectedId === tech.id}
              onClick={() => setSelectedId(tech.id)}
            >
              <span className="tx-picker-code">{tech.code}</span>
              <span>{locale === 'en' ? tech.nameEn : tech.nameZh}</span>
              {selectedId === tech.id && <Check style={{ width: 13, height: 13, marginLeft: 'auto', flex: 'none' }} />}
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <Dialog open={open} title={c.promoteDemoTitle} layer="elevated" className="tx-dialog-md" onClose={onClose}>
      <div className="tx-form">
        <div className="tx-context-card">
          <div className="tx-context-thumb">
            {asset.mediaType === 'UI_MOTION' ? (
              <span>{asset.code}</span>
            ) : (
              <img src={`/media/${encodeURIComponent(asset.id)}/thumb_480/${asset.currentVersion}`} alt="" />
            )}
          </div>
          <div className="tx-context-meta">
            <strong>{asset.title || asset.code}</strong>
            <small>#{asset.code}</small>
          </div>
        </div>

        {!eligible ? (
          <p role="alert" className="error">{c.promoteDemoIneligible}</p>
        ) : (
          <>
            <p className="tx-hint">{c.promoteDemoSubtitle}</p>
            <Input
              value={query}
              placeholder={c.pickPlaceholder}
              onChange={e => setQuery(e.target.value)}
            />
            {renderGroup(c.annotatedOnAsset, annotatedList)}
            {renderGroup(c.allTechniques, otherList)}
            {mutation.isError && <p role="alert" className="error">{t('request_failed')}</p>}
            <div className="tx-footer">
              <div className="tx-footer-right">
                <Button variant="ghost" disabled={mutation.isPending} onClick={onClose}>{c.cancel}</Button>
                <Button
                  variant="primary"
                  disabled={!selectedId || mutation.isPending}
                  onClick={() => selectedId && mutation.mutate(selectedId)}
                >
                  <Award />{c.promoteDemoAction}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
