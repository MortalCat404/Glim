import type { CurationDemoSummary, DomainDto, TechniqueDto, TechniqueRelationDto } from '@glim/contracts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ChevronDown, GitMerge, MoreHorizontal, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { Input } from '../../components/ui/Input.js'
import { Menu, MenuItem } from '../../components/ui/Menu.js'
import { Select } from '../../components/ui/Select.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { useToast } from '../../components/ui/Toast.js'
import { useLocale } from '../../i18n/locale.js'
import { useDebouncedTerm } from '../search/api.js'
import { invalidateDiscovery } from '../search/useDomainEventsInvalidation.js'
import { AliasTokenInput } from './AliasTokenInput.js'
import { taxonomyApi } from './api.js'
import { useTaxonomyCopy } from './copy.js'
import './taxonomy.css'

export interface TechniqueEditorDialogProps {
  open: boolean
  mode: 'create' | 'edit'
  technique?: TechniqueDto | undefined
  initialDemo?: CurationDemoSummary | null | undefined
  initialRelations?: readonly TechniqueRelationDto[] | undefined
  domains: readonly DomainDto[]
  techniques: readonly TechniqueDto[]
  layer?: 'base' | 'elevated'
  onClose: () => void
  onSaved?: (technique: TechniqueDto) => void
  onMerged?: (target: TechniqueDto) => void
}

interface ConfusableDraft {
  relatedTechniqueId: string
  comparisonNoteZh: string
  comparisonNoteEn: string
}

export function TechniqueEditorDialog({
  open,
  mode,
  technique,
  initialDemo = null,
  initialRelations = [],
  domains,
  techniques,
  layer = 'base',
  onClose,
  onSaved,
  onMerged,
}: TechniqueEditorDialogProps) {
  const { locale, t } = useLocale()
  const c = useTaxonomyCopy()
  const notify = useToast()
  const client = useQueryClient()

  const [domainId, setDomainId] = useState(() => technique?.domainId ?? domains[0]?.id ?? '')
  const [nameZh, setNameZh] = useState(() => technique?.nameZh ?? '')
  const [nameEn, setNameEn] = useState(() => technique?.nameEn ?? '')
  const [aliasesZh, setAliasesZh] = useState<string[]>(() => technique?.aliasesZh ?? [])
  const [aliasesEn, setAliasesEn] = useState<string[]>(() => technique?.aliasesEn ?? [])
  const [summaryZh, setSummaryZh] = useState(() => technique?.summaryZh ?? '')
  const [summaryEn, setSummaryEn] = useState(() => technique?.summaryEn ?? '')
  const [guideZh, setGuideZh] = useState(() => technique?.implementationGuideZh ?? '')
  const [guideEn, setGuideEn] = useState(() => technique?.implementationGuideEn ?? '')
  const [promptZh, setPromptZh] = useState(() => technique?.promptSnippetZh ?? '')
  const [promptEn, setPromptEn] = useState(() => technique?.promptSnippetEn ?? '')
  const [craftOpen, setCraftOpen] = useState(false)

  const [demoAsset, setDemoAsset] = useState<CurationDemoSummary | null>(() => initialDemo)
  const [demoQuery, setDemoQuery] = useState('')
  const debouncedDemo = useDebouncedTerm(demoQuery)

  const [confusables, setConfusables] = useState<ConfusableDraft[]>(() =>
    initialRelations
      .filter(rel => rel.type === 'CONFUSABLE')
      .map(rel => ({
        relatedTechniqueId: rel.relatedTechniqueId === technique?.id ? rel.techniqueId : rel.relatedTechniqueId,
        comparisonNoteZh: rel.comparisonNoteZh ?? '',
        comparisonNoteEn: rel.comparisonNoteEn ?? '',
      })),
  )
  const [newConfTarget, setNewConfTarget] = useState('')
  const [newConfDiffZh, setNewConfDiffZh] = useState('')
  const [newConfDiffEn, setNewConfDiffEn] = useState('')
  const [confError, setConfError] = useState('')

  const [mergeOpen, setMergeOpen] = useState(false)
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [deprecateOpen, setDeprecateOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)

  const isDirty = useMemo(() => {
    if (mode === 'create') {
      return Boolean(nameZh.trim() || nameEn.trim() || summaryZh.trim() || summaryEn.trim() || aliasesZh.length || aliasesEn.length)
    }
    if (!technique) return false
    return (
      domainId !== technique.domainId
      || nameZh !== technique.nameZh
      || nameEn !== technique.nameEn
      || summaryZh !== technique.summaryZh
      || summaryEn !== technique.summaryEn
      || guideZh !== technique.implementationGuideZh
      || guideEn !== technique.implementationGuideEn
      || promptZh !== technique.promptSnippetZh
      || promptEn !== technique.promptSnippetEn
      || JSON.stringify(aliasesZh) !== JSON.stringify(technique.aliasesZh)
      || JSON.stringify(aliasesEn) !== JSON.stringify(technique.aliasesEn)
      || (demoAsset?.id ?? null) !== (initialDemo?.id ?? null)
    )
  }, [
    mode, technique, domainId, nameZh, nameEn, summaryZh, summaryEn,
    guideZh, guideEn, promptZh, promptEn, aliasesZh, aliasesEn, demoAsset, initialDemo,
  ])

  const demoSearch = useQuery({
    queryKey: ['taxonomy', 'demo-search', debouncedDemo],
    enabled: open && debouncedDemo.length > 0,
    queryFn: ({ signal }) => taxonomyApi.searchDemoAssets(debouncedDemo, signal),
    staleTime: 15_000,
    retry: false,
  })

  const impactQuery = useQuery({
    queryKey: ['taxonomy', 'merge-impact', technique?.id, mergeTargetId],
    enabled: mergeOpen && Boolean(technique?.id) && Boolean(mergeTargetId),
    queryFn: ({ signal }) => taxonomyApi.mergeImpact(technique!.id, mergeTargetId, signal),
    gcTime: 0,
    retry: false,
  })

  const saveMutation = useMutation({
    mutationFn: async () => {
      const confPayload = confusables.map(item => ({
        relatedTechniqueId: item.relatedTechniqueId,
        comparisonNoteZh: item.comparisonNoteZh.trim() || null,
        comparisonNoteEn: item.comparisonNoteEn.trim() || null,
      }))
      if (mode === 'create') {
        return taxonomyApi.create({
          domainId,
          ...(nameZh.trim() && { nameZh: nameZh.trim() }),
          ...(nameEn.trim() && { nameEn: nameEn.trim() }),
          aliasesZh,
          aliasesEn,
          summaryZh,
          summaryEn,
          implementationGuideZh: guideZh,
          implementationGuideEn: guideEn,
          promptSnippetZh: promptZh,
          promptSnippetEn: promptEn,
          demoAssetId: demoAsset?.id ?? null,
          ...(confPayload.length && { confusableRelations: confPayload }),
        })
      }
      return taxonomyApi.update(technique!.id, {
        domainId,
        ...(nameZh.trim() && { nameZh: nameZh.trim() }),
        ...(nameEn.trim() && { nameEn: nameEn.trim() }),
        aliasesZh,
        aliasesEn,
        summaryZh,
        summaryEn,
        implementationGuideZh: guideZh,
        implementationGuideEn: guideEn,
        promptSnippetZh: promptZh,
        promptSnippetEn: promptEn,
        demoAssetId: demoAsset?.id ?? null,
        confusableRelations: confPayload,
      })
    },
    onSuccess: saved => {
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
      void client.invalidateQueries({ queryKey: ['technique', saved.id] })
      notify({ text: mode === 'create' ? c.entryCreated : c.entrySaved })
      onSaved?.(saved)
      onClose()
    },
  })

  const mergeMutation = useMutation({
    mutationFn: () => taxonomyApi.merge(technique!.id, { targetId: mergeTargetId }),
    onSuccess: target => {
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
      notify({ text: c.mergedToast(locale === 'en' ? target.nameEn : target.nameZh) })
      setMergeOpen(false)
      onMerged?.(target)
      onClose()
    },
  })

  const deprecateMutation = useMutation({
    mutationFn: () => taxonomyApi.deprecate(technique!.id),
    onSuccess: updated => {
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
      const name = locale === 'en' ? updated.nameEn : updated.nameZh
      notify({
        text: c.deprecatedToast(name),
        action: {
          label: c.undo,
          onClick: () => {
            void taxonomyApi.restore(updated.id).then(() => {
              void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
              notify({ text: c.restoredToast(name) })
            })
          },
        },
      })
      setDeprecateOpen(false)
      onSaved?.(updated)
      onClose()
    },
  })

  const restoreMutation = useMutation({
    mutationFn: () => taxonomyApi.restore(technique!.id),
    onSuccess: updated => {
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
      notify({ text: c.restoredToast(locale === 'en' ? updated.nameEn : updated.nameZh) })
      onSaved?.(updated)
      onClose()
    },
  })

  const otherActive = useMemo(
    () => techniques.filter(item => item.status === 'ACTIVE' && item.id !== technique?.id),
    [techniques, technique?.id],
  )
  const techById = useMemo(() => new Map(techniques.map(item => [item.id, item])), [techniques])
  const labelOf = (item: TechniqueDto) => (locale === 'en' ? item.nameEn : item.nameZh)

  function addConfusable() {
    if (!newConfTarget || newConfTarget === technique?.id) return
    if (!newConfDiffZh.trim() && !newConfDiffEn.trim()) {
      setConfError(c.confusableNeedDiff)
      return
    }
    setConfError('')
    setConfusables(prev => [
      ...prev.filter(row => row.relatedTechniqueId !== newConfTarget),
      { relatedTechniqueId: newConfTarget, comparisonNoteZh: newConfDiffZh.trim(), comparisonNoteEn: newConfDiffEn.trim() },
    ])
    setNewConfTarget('')
    setNewConfDiffZh('')
    setNewConfDiffEn('')
  }

  function requestClose() {
    if (saveMutation.isPending || mergeMutation.isPending || deprecateMutation.isPending) return
    if (isDirty) { setDiscardOpen(true); return }
    onClose()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!nameZh.trim() && !nameEn.trim()) return
    saveMutation.mutate()
  }

  const busy = saveMutation.isPending || restoreMutation.isPending

  return (
    <>
      <Dialog
        open={open}
        title={mode === 'create' ? c.createTitle : `${c.editTitle} · ${technique?.code ?? ''}`}
        layer={layer}
        className="tx-dialog-lg"
        onClose={requestClose}
      >
        <form
          className="tx-form"
          onSubmit={handleSubmit}
          onKeyDown={e => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !mergeOpen && !deprecateOpen && !discardOpen) {
              e.preventDefault()
              e.stopPropagation()
              if (!busy && (nameZh.trim() || nameEn.trim())) saveMutation.mutate()
            }
          }}
        >
          <label className="field">
            {c.domain}
            <Select value={domainId} disabled={busy} onChange={e => setDomainId(e.target.value)}>
              {domains.map(d => (
                <option key={d.id} value={d.id}>{locale === 'en' ? d.nameEn : d.nameZh}</option>
              ))}
            </Select>
          </label>

          <div className="tx-grid-2">
            <label className="field">
              {c.nameZh}
              <Input value={nameZh} maxLength={120} disabled={busy} onChange={e => setNameZh(e.target.value)} />
            </label>
            <label className="field">
              {c.nameEn}
              <Input value={nameEn} maxLength={120} disabled={busy} onChange={e => setNameEn(e.target.value)} />
            </label>
          </div>

          <div className="tx-grid-2">
            <div className="field">
              <label>{c.aliasesZh}</label>
              <AliasTokenInput values={aliasesZh} onChange={setAliasesZh} placeholder={c.aliasPlaceholder} disabled={busy} />
            </div>
            <div className="field">
              <label>{c.aliasesEn}</label>
              <AliasTokenInput values={aliasesEn} onChange={setAliasesEn} placeholder={c.aliasPlaceholder} disabled={busy} />
            </div>
          </div>

          <div className="tx-grid-2">
            <label className="field">
              {c.summaryZh}
              <Textarea rows={2} maxLength={2000} disabled={busy} value={summaryZh} onChange={e => setSummaryZh(e.target.value)} />
            </label>
            <label className="field">
              {c.summaryEn}
              <Textarea rows={2} maxLength={2000} disabled={busy} value={summaryEn} onChange={e => setSummaryEn(e.target.value)} />
            </label>
          </div>

          <div className="tx-section">
            <div className="tx-section-head">
              <strong>{c.demoAsset}</strong>
              {demoAsset && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDemoAsset(null)}>
                  <X />{c.demoClear}
                </Button>
              )}
            </div>
            {demoAsset && (
              <div className="tx-context-card">
                <div className="tx-context-thumb">
                  {demoAsset.mediaType === 'UI_MOTION' ? (
                    <span>{demoAsset.code}</span>
                  ) : (
                    <img src={`/media/${encodeURIComponent(demoAsset.id)}/thumb_480/${demoAsset.currentVersion}`} alt="" />
                  )}
                </div>
                <div className="tx-context-meta">
                  <strong>#{demoAsset.code} · {demoAsset.title || demoAsset.code}</strong>
                  <small>{c.demoPinned}</small>
                </div>
              </div>
            )}
            <Input
              value={demoQuery}
              disabled={busy}
              placeholder={c.demoSearchPlaceholder}
              onChange={e => setDemoQuery(e.target.value)}
            />
            {demoSearch.data && demoSearch.data.length > 0 && (
              <div className="tx-demo-list">
                {demoSearch.data.map(asset => (
                  <button
                    key={asset.id}
                    type="button"
                    className="tx-demo-opt"
                    aria-pressed={demoAsset?.id === asset.id}
                    onClick={() => {
                      setDemoAsset({
                        id: asset.id, code: asset.code, title: asset.title,
                        mediaType: asset.mediaType, currentVersion: asset.currentVersion,
                      })
                      setDemoQuery('')
                    }}
                  >
                    <span className="tx-picker-code">#{asset.code}</span>
                    <span>{asset.title || asset.code}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="tx-section">
            <div className="tx-section-head">
              <strong>{c.confusableTitle}</strong>
            </div>
            <small className="tx-hint">{c.confusableHint}</small>
            {confusables.map(row => {
              const target = techById.get(row.relatedTechniqueId)
              return (
                <div key={row.relatedTechniqueId} className="tx-conf-row">
                  <div>
                    <strong>{target ? `${labelOf(target)} (${target.code})` : row.relatedTechniqueId}</strong>
                    <p>{(locale === 'en' ? row.comparisonNoteEn || row.comparisonNoteZh : row.comparisonNoteZh || row.comparisonNoteEn)}</p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Remove"
                    onClick={() => setConfusables(prev => prev.filter(r => r.relatedTechniqueId !== row.relatedTechniqueId))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              )
            })}
            <div className="tx-grid-2">
              <Select value={newConfTarget} disabled={busy} onChange={e => setNewConfTarget(e.target.value)}>
                <option value="">{c.confusableTarget}</option>
                {otherActive.map(item => (
                  <option key={item.id} value={item.id}>{labelOf(item)} · {item.code}</option>
                ))}
              </Select>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !newConfTarget}
                onClick={addConfusable}
              >
                <Plus />{c.addConfusable}
              </Button>
            </div>
            {newConfTarget && (
              <div className="tx-grid-2">
                <Input
                  placeholder={c.confusableDiffZh}
                  value={newConfDiffZh}
                  onChange={e => { setNewConfDiffZh(e.target.value); setConfError('') }}
                />
                <Input
                  placeholder={c.confusableDiffEn}
                  value={newConfDiffEn}
                  onChange={e => { setNewConfDiffEn(e.target.value); setConfError('') }}
                />
              </div>
            )}
            {confError && <p role="alert" className="error">{confError}</p>}
          </div>

          <div className="tx-section">
            <button
              type="button"
              className="tx-section-head"
              aria-expanded={craftOpen}
              onClick={() => setCraftOpen(v => !v)}
            >
              <strong>{c.craftSection}</strong>
              <ChevronDown style={{ transform: craftOpen ? 'rotate(180deg)' : undefined, transition: 'transform .16s var(--ease-out)' }} />
            </button>
            {craftOpen && (
              <div className="tx-form">
                <div className="tx-grid-2">
                  <label className="field">
                    {c.guideZh}
                    <Textarea rows={3} maxLength={4000} disabled={busy} value={guideZh} onChange={e => setGuideZh(e.target.value)} />
                  </label>
                  <label className="field">
                    {c.guideEn}
                    <Textarea rows={3} maxLength={4000} disabled={busy} value={guideEn} onChange={e => setGuideEn(e.target.value)} />
                  </label>
                </div>
                <div className="tx-grid-2">
                  <label className="field">
                    {c.promptZh}
                    <Textarea rows={3} maxLength={2000} disabled={busy} value={promptZh} onChange={e => setPromptZh(e.target.value)} />
                  </label>
                  <label className="field">
                    {c.promptEn}
                    <Textarea rows={3} maxLength={2000} disabled={busy} value={promptEn} onChange={e => setPromptEn(e.target.value)} />
                  </label>
                </div>
              </div>
            )}
          </div>

          {saveMutation.isError && <p role="alert" className="error">{t('request_failed')}</p>}

          <div className="tx-footer">
            {mode === 'edit' && technique && (
              <Menu
                trigger={
                  <Button variant="ghost" size="sm" aria-label={c.governance}>
                    <MoreHorizontal /><span>{c.governance}</span>
                  </Button>
                }
              >
                {technique.status === 'ACTIVE' && (
                  <MenuItem onClick={() => { setMergeTargetId(''); setMergeOpen(true) }}>
                    <GitMerge /><span>{c.mergeAction}</span>
                  </MenuItem>
                )}
                {technique.status === 'ACTIVE' ? (
                  <MenuItem className="menu-item danger" onClick={() => setDeprecateOpen(true)}>
                    <Archive /><span>{c.deprecateAction}</span>
                  </MenuItem>
                ) : technique.status === 'DEPRECATED' ? (
                  <MenuItem onClick={() => restoreMutation.mutate()}>
                    <RotateCcw /><span>{c.restoreAction}</span>
                  </MenuItem>
                ) : null}
              </Menu>
            )}
            <div className="tx-footer-right">
              <Button variant="ghost" disabled={busy} onClick={requestClose}>{c.cancel}</Button>
              <Button variant="primary" type="submit" disabled={busy || (!nameZh.trim() && !nameEn.trim())}>
                {mode === 'create' ? c.createEntry : c.saveEntry}
              </Button>
            </div>
          </div>
        </form>
      </Dialog>

      {mode === 'edit' && technique && (
        <Dialog
          open={mergeOpen}
          title={c.mergeTitle}
          layer="elevated"
          className="tx-dialog-md"
          onClose={() => { if (!mergeMutation.isPending) setMergeOpen(false) }}
        >
          <div className="tx-form">
            <strong>{labelOf(technique)} · {technique.code}</strong>
            <label className="field">
              {c.mergeTarget}
              <Select value={mergeTargetId} disabled={mergeMutation.isPending} onChange={e => setMergeTargetId(e.target.value)}>
                <option value="">—</option>
                {otherActive.map(item => (
                  <option key={item.id} value={item.id}>{labelOf(item)} · {item.code}</option>
                ))}
              </Select>
            </label>
            {mergeTargetId && (
              <div className="tx-impact-list">
                {impactQuery.isPending ? (
                  <span>{c.mergeImpactLoading}</span>
                ) : impactQuery.data ? (
                  <>
                    <div><strong>{c.mergeImpactAssets(impactQuery.data.affectedAssetCount)}</strong> · {c.mergeImpactNotes(impactQuery.data.annotationCount)}</div>
                    {impactQuery.data.overlappingAnnotationCount > 0 && (
                      <div>{c.mergeImpactOverlap(impactQuery.data.overlappingAnnotationCount)}</div>
                    )}
                    <div>{c.mergeImpactAliases(impactQuery.data.aliasCountToAdd)}</div>
                    <small className="tx-hint">{c.mergeImpactSafe}</small>
                  </>
                ) : (
                  <p role="alert" className="error">{t('request_failed')}</p>
                )}
              </div>
            )}
            {mergeMutation.isError && <p role="alert" className="error">{t('request_failed')}</p>}
            <div className="tx-footer">
              <div className="tx-footer-right">
                <Button variant="ghost" disabled={mergeMutation.isPending} onClick={() => setMergeOpen(false)}>{c.cancel}</Button>
                <Button
                  variant="primary"
                  disabled={!mergeTargetId || mergeMutation.isPending}
                  onClick={() => mergeMutation.mutate()}
                >
                  <GitMerge />{c.confirmMerge}
                </Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {mode === 'edit' && technique && (
        <ConfirmDialog
          open={deprecateOpen}
          title={c.deprecateTitle(labelOf(technique))}
          description={c.deprecateDesc}
          confirmLabel={c.confirmDeprecate}
          tone="danger"
          busy={deprecateMutation.isPending}
          onConfirm={() => deprecateMutation.mutate()}
          onClose={() => setDeprecateOpen(false)}
        />
      )}

      <ConfirmDialog
        open={discardOpen}
        title={c.discardTitle}
        description={c.discardDesc}
        confirmLabel={c.discardConfirm}
        cancelLabel={c.keepEditing}
        tone="warning"
        onConfirm={() => { setDiscardOpen(false); onClose() }}
        onClose={() => setDiscardOpen(false)}
      />
    </>
  )
}
