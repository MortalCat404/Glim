import type { DomainDto, TechniqueDto, UserRole } from '@glim/contracts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Info, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { Input } from '../../components/ui/Input.js'
import { Select } from '../../components/ui/Select.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { useToast } from '../../components/ui/Toast.js'
import { useLocale } from '../../i18n/locale.js'
import { useDebouncedTerm, type GalleryAsset } from '../search/api.js'
import { invalidateDiscovery } from '../search/useDomainEventsInvalidation.js'
import { AliasTokenInput } from './AliasTokenInput.js'
import { canPromoteAsDemo, taxonomyApi } from './api.js'
import { useTaxonomyCopy } from './copy.js'
import { findSimilarTechniquesInList } from './similarity.js'
import './taxonomy.css'

export interface ProposeContext {
  initialQuery?: string | undefined
  domainId?: string | undefined
  whySaved?: string | null | undefined
  sourceAsset?: Pick<GalleryAsset, 'id' | 'code' | 'title' | 'mediaType' | 'currentVersion' | 'spaceType' | 'licenseType' | 'status'> | undefined
  segmentRange?: { startMs: number; endMs: number } | undefined
}

export interface ProposeTechniqueDialogProps {
  open: boolean
  domains: readonly DomainDto[]
  techniques: readonly TechniqueDto[]
  role?: UserRole | undefined
  context?: ProposeContext | undefined
  layer?: 'base' | 'elevated'
  onClose: () => void
  onUseExisting?: (technique: TechniqueDto) => void
  onProposed?: (technique: TechniqueDto) => void
}

function fmtSec(ms: number) {
  return `${(ms / 1000).toFixed(1)}s`
}

export function ProposeTechniqueDialog({
  open,
  domains,
  techniques,
  role = 'MEMBER',
  context,
  layer = 'elevated',
  onClose,
  onUseExisting,
  onProposed,
}: ProposeTechniqueDialogProps) {
  const { locale, t } = useLocale()
  const c = useTaxonomyCopy()
  const notify = useToast()
  const client = useQueryClient()
  const isCurator = role === 'CURATOR' || role === 'ADMIN'

  const [tab, setTab] = useState<'propose' | 'mine'>('propose')
  const [domainId, setDomainId] = useState(() => context?.domainId || domains[0]?.id || '')
  const [nameZh, setNameZh] = useState(() => {
    const q = context?.initialQuery?.trim() ?? ''
    return q && /[\u3400-\u9fff]/u.test(q) ? q : ''
  })
  const [nameEn, setNameEn] = useState(() => {
    const q = context?.initialQuery?.trim() ?? ''
    return q && !/[\u3400-\u9fff]/u.test(q) ? q : ''
  })
  const [summaryText, setSummaryText] = useState(() => context?.whySaved?.trim() ?? '')
  const [aliases, setAliases] = useState<string[]>([])
  const [demoAsset, setDemoAsset] = useState<ProposeContext['sourceAsset'] | null>(() =>
    context?.sourceAsset && canPromoteAsDemo(context.sourceAsset) ? context.sourceAsset : null,
  )
  const [demoQuery, setDemoQuery] = useState('')
  const debouncedDemo = useDebouncedTerm(demoQuery)
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  useEffect(() => {
    if (!domainId && domains[0]) setDomainId(domains[0].id)
  }, [domainId, domains])

  const isDirty = Boolean(
    nameZh.trim() !== (context?.initialQuery && /[\u3400-\u9fff]/u.test(context.initialQuery) ? context.initialQuery.trim() : '')
    || nameEn.trim() !== (context?.initialQuery && !/[\u3400-\u9fff]/u.test(context.initialQuery) ? context.initialQuery.trim() : '')
    || summaryText.trim() !== (context?.whySaved?.trim() ?? '')
    || aliases.length > 0,
  )

  const similar = useMemo(() => {
    const q = nameZh.trim() || nameEn.trim()
    if (!q) return []
    return findSimilarTechniquesInList(techniques, {
      query: q,
      ...(nameEn.trim() && nameZh.trim() ? { nameEn: nameEn.trim() } : {}),
      ...(domainId ? { domainId } : {}),
      limit: 4,
    })
  }, [techniques, nameZh, nameEn, domainId])

  const topMatch = similar[0]
  const exactMatch = topMatch?.tier === 'EXACT' ? topMatch : undefined
  const highMatch = topMatch?.tier === 'HIGH' ? topMatch : undefined
  const relatedMatches = similar.filter(m => m.tier === 'RELATED')

  const demoSearch = useQuery({
    queryKey: ['taxonomy', 'demo-search', debouncedDemo],
    enabled: open && tab === 'propose' && debouncedDemo.length > 0,
    queryFn: ({ signal }) => taxonomyApi.searchDemoAssets(debouncedDemo, signal),
    staleTime: 15_000,
    retry: false,
  })

  const myProposals = useQuery({
    queryKey: ['taxonomy', 'my-proposals'],
    enabled: open && tab === 'mine',
    queryFn: ({ signal }) => taxonomyApi.myProposals(signal),
    gcTime: 0,
    retry: false,
  })

  const proposeMutation = useMutation({
    mutationFn: taxonomyApi.propose,
    onSuccess: created => {
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
      void client.invalidateQueries({ queryKey: ['taxonomy', 'my-proposals'] })
      notify({ text: c.submitted })
      onProposed?.(created)
      onClose()
    },
  })

  const addAliasMutation = useMutation({
    mutationFn: async (target: TechniqueDto) => {
      const nextZh = nameZh.trim() ? [...target.aliasesZh, nameZh.trim()] : target.aliasesZh
      const nextEn = nameEn.trim() ? [...target.aliasesEn, nameEn.trim()] : target.aliasesEn
      return taxonomyApi.update(target.id, { aliasesZh: nextZh, aliasesEn: nextEn })
    },
    onSuccess: updated => {
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
      const added = nameZh.trim() || nameEn.trim()
      const targetName = locale === 'en' ? updated.nameEn : updated.nameZh
      notify({ text: c.aliasAdded(added, targetName) })
      onUseExisting?.(updated)
      onClose()
    },
  })

  function requestClose() {
    if (proposeMutation.isPending || addAliasMutation.isPending) return
    if (isDirty && tab === 'propose') {
      setConfirmDiscard(true)
      return
    }
    onClose()
  }

  function submitProposal(suggestedAliasForId?: string) {
    if (!nameZh.trim() && !nameEn.trim()) return
    if (!domainId) return
    const summaryVal = summaryText.trim()
    const seg = context?.segmentRange
    proposeMutation.mutate({
      domainId,
      ...(nameZh.trim() && { nameZh: nameZh.trim() }),
      ...(nameEn.trim() && { nameEn: nameEn.trim() }),
      ...(aliases.length && (locale === 'en' ? { aliasesEn: aliases } : { aliasesZh: aliases })),
      ...(summaryVal && (locale === 'en' ? { summaryEn: summaryVal } : { summaryZh: summaryVal })),
      ...(demoAsset && { demoAssetId: demoAsset.id }),
      ...(context?.sourceAsset && { sourceAssetId: context.sourceAsset.id }),
      ...(seg && seg.endMs > seg.startMs && { segmentStartMs: seg.startMs, segmentEndMs: seg.endMs }),
      ...(suggestedAliasForId && { suggestedAliasForId }),
    })
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (exactMatch && onUseExisting) {
      onUseExisting(exactMatch.technique)
      onClose()
      return
    }
    submitProposal()
  }

  const labelOf = (tech: TechniqueDto) => (locale === 'en' ? tech.nameEn : tech.nameZh)
  const busy = proposeMutation.isPending || addAliasMutation.isPending

  return (
    <>
      <Dialog
        open={open}
        title={context?.sourceAsset ? c.proposeFromAsset : c.proposeTitle}
        layer={layer}
        className="tx-dialog-md"
        onClose={requestClose}
      >
        <div className="tx-form">
          {!isCurator && (
            <div className="tx-subtabs" role="group" aria-label={c.proposeTitle}>
              <button type="button" aria-pressed={tab === 'propose'} onClick={() => setTab('propose')}>
                {c.proposeNew}
              </button>
              <button type="button" aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>
                {c.myProposals}
              </button>
            </div>
          )}

          {tab === 'mine' ? (
            <div className="tx-form">
              {myProposals.isPending && <p role="status" className="tx-hint">{t('session_check')}</p>}
              {myProposals.isError && <p role="alert" className="error">{t('request_failed')}</p>}
              {myProposals.data && myProposals.data.items.length === 0 && (
                <p className="tx-hint">{c.myProposalsEmpty}</p>
              )}
              {myProposals.data?.items.map(entry => {
                const tech = entry.technique
                const statusKey = `status${tech.status}` as 'statusPROPOSED' | 'statusACTIVE' | 'statusMERGED' | 'statusDEPRECATED'
                const targetName = locale === 'en' ? entry.mergedIntoNameEn : entry.mergedIntoNameZh
                return (
                  <div key={tech.id} className="tx-my-item">
                    <div className="tx-my-head">
                      <strong>{labelOf(tech)} <span className="tx-picker-code">{tech.code}</span></strong>
                      <span className="tx-status" data-status={tech.status}>{c[statusKey]}</span>
                    </div>
                    {entry.mergedIntoCode && targetName && (
                      <small>{c.mergedInto(entry.mergedIntoCode, targetName)}</small>
                    )}
                    {entry.declineReason && (
                      <small>{c.declineReasonLabel}: {entry.declineReason}</small>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <form
              className="tx-form"
              onSubmit={onSubmit}
              onKeyDown={e => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  e.stopPropagation()
                  if (exactMatch && onUseExisting) {
                    onUseExisting(exactMatch.technique)
                    onClose()
                  } else if (!busy && (nameZh.trim() || nameEn.trim())) {
                    submitProposal()
                  }
                }
              }}
            >
              {context?.sourceAsset && (
                <div className="tx-context-card">
                  <div className="tx-context-thumb">
                    {context.sourceAsset.mediaType === 'UI_MOTION' ? (
                      <span>{context.sourceAsset.code}</span>
                    ) : (
                      <img
                        src={`/media/${encodeURIComponent(context.sourceAsset.id)}/thumb_480/${context.sourceAsset.currentVersion}`}
                        alt=""
                      />
                    )}
                  </div>
                  <div className="tx-context-meta">
                    <strong>{context.sourceAsset.title || context.sourceAsset.code}</strong>
                    <small>
                      <span>{c.attachedDemo}</span>
                      <span>#{context.sourceAsset.code}</span>
                      {context.segmentRange && (
                        <span className="tx-seg-pill">
                          {c.segmentTag} {fmtSec(context.segmentRange.startMs)}–{fmtSec(context.segmentRange.endMs)}
                        </span>
                      )}
                    </small>
                  </div>
                </div>
              )}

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
              <small className="tx-hint">{c.nameHint}</small>

              {exactMatch && (
                <div className="tx-dedupe" data-tier="EXACT" role="status">
                  <div className="tx-dedupe-head">
                    <AlertTriangle /><span>{c.exactTitle}</span>
                  </div>
                  <p>{c.exactDesc(labelOf(exactMatch.technique), exactMatch.technique.code)}</p>
                  {onUseExisting && (
                    <div className="tx-dedupe-actions">
                      <Button variant="primary" size="sm" onClick={() => { onUseExisting(exactMatch.technique); onClose() }}>
                        <Check />{c.useExisting(labelOf(exactMatch.technique))}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {!exactMatch && highMatch && (
                <div className="tx-dedupe" data-tier="HIGH" role="status">
                  <div className="tx-dedupe-head">
                    <Sparkles /><span>{c.highTitle}</span>
                  </div>
                  <p>{c.highDesc(labelOf(highMatch.technique), highMatch.technique.code)}</p>
                  <div className="tx-dedupe-actions">
                    {isCurator ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busy}
                        onClick={() => addAliasMutation.mutate(highMatch.technique)}
                      >
                        {c.addAsAlias(labelOf(highMatch.technique))}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => submitProposal(highMatch.technique.id)}
                      >
                        {c.suggestAsAlias(labelOf(highMatch.technique))}
                      </Button>
                    )}
                    {onUseExisting && (
                      <Button variant="ghost" size="sm" onClick={() => { onUseExisting(highMatch.technique); onClose() }}>
                        {c.useExisting(labelOf(highMatch.technique))}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {!exactMatch && !highMatch && relatedMatches.length > 0 && (
                <div className="tx-dedupe" data-tier="RELATED">
                  <div className="tx-dedupe-head">
                    <Info />
                    <span>{c.relatedHint} {relatedMatches.map(m => `${labelOf(m.technique)} (${m.technique.code})`).join(' · ')}</span>
                  </div>
                </div>
              )}

              <label className="field">
                {locale === 'en' ? c.summaryEn : c.summaryZh}
                <Textarea
                  rows={2}
                  maxLength={2000}
                  disabled={busy}
                  placeholder={c.summaryHint}
                  value={summaryText}
                  onChange={e => setSummaryText(e.target.value)}
                />
              </label>

              <div className="field">
                <label>{locale === 'en' ? c.aliasesEn : c.aliasesZh}</label>
                <AliasTokenInput
                  values={aliases}
                  onChange={setAliases}
                  placeholder={c.aliasPlaceholder}
                  disabled={busy}
                />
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
                        onClick={() => { setDemoAsset(asset); setDemoQuery('') }}
                      >
                        <span className="tx-picker-code">#{asset.code}</span>
                        <span>{asset.title || asset.code}</span>
                      </button>
                    ))}
                  </div>
                )}
                <small className="tx-hint">{c.demoOnlyPublic}</small>
              </div>

              {(proposeMutation.isError || addAliasMutation.isError) && (
                <p role="alert" className="error">{t('request_failed')}</p>
              )}

              <div className="tx-footer">
                <div className="tx-footer-right">
                  <Button variant="ghost" disabled={busy} onClick={requestClose}>{c.cancel}</Button>
                  {exactMatch && onUseExisting ? (
                    <Button variant="primary" type="submit">
                      {c.useExisting(labelOf(exactMatch.technique))}
                    </Button>
                  ) : (
                    <Button
                      variant={highMatch ? 'secondary' : 'primary'}
                      type="submit"
                      disabled={busy || (!nameZh.trim() && !nameEn.trim())}
                    >
                      {busy ? c.submitting : c.submitProposal}
                    </Button>
                  )}
                </div>
              </div>
            </form>
          )}
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmDiscard}
        title={c.discardTitle}
        description={c.discardDesc}
        confirmLabel={c.discardConfirm}
        cancelLabel={c.keepEditing}
        tone="warning"
        onConfirm={() => { setConfirmDiscard(false); onClose() }}
        onClose={() => setConfirmDiscard(false)}
      />
    </>
  )
}
