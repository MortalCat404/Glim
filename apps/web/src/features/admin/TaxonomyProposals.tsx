import type { CurationTechniqueItem, ProposalCurationItem, TechniqueDto } from '@glim/contracts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Award, ChevronDown, GitMerge, Pencil, Plus, RotateCcw, Tags } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { Input } from '../../components/ui/Input.js'
import { Select } from '../../components/ui/Select.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { pushToast, useToast } from '../../components/ui/Toast.js'
import { useLocale } from '../../i18n/locale.js'
import { QueryState } from '../agents/Access.js'
import { summary } from '../search/copy.js'
import { invalidateDiscovery } from '../search/useDomainEventsInvalidation.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { taxonomyApi, TechniqueEditorDialog } from '../taxonomy/index.js'
import { adminApi } from './api.js'
import { useAdminCopy } from './copy.js'

type CurationTab = 'proposals' | 'synonyms' | 'dictionary'
type DictFilter = 'ALL' | 'ACTIVE' | 'HAS_DEMO' | 'ZERO_ASSETS' | 'DEPRECATED'

function SynonymQuickAdd({ item, disabled }: { item: CurationTechniqueItem; disabled?: boolean }) {
  const { locale, t } = useLocale()
  const c = useAdminCopy()
  const notify = useToast()
  const client = useQueryClient()
  const [val, setVal] = useState('')
  const composingRef = useRef(false)

  const mutation = useMutation({
    mutationFn: (alias: string) => {
      const isCjk = /[\u3400-\u9fff]/u.test(alias)
      const patch = isCjk
        ? { aliasesZh: [...item.technique.aliasesZh, alias] }
        : { aliasesEn: [...item.technique.aliasesEn, alias] }
      return taxonomyApi.update(item.technique.id, patch)
    },
    onSuccess: () => {
      setVal('')
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
      void client.invalidateQueries({ queryKey: ['taxonomy', 'curation'] })
      notify({ text: c.aliasSaved })
    },
    onError: () => pushToast({ title: t('request_failed'), tone: 'error' }),
  })

  return (
    <div className="cur-syn-add">
      <Input
        value={val}
        disabled={disabled || mutation.isPending}
        placeholder={c.addAliasPlaceholder}
        aria-label={`${c.addAliasPlaceholder} ${locale === 'en' ? item.technique.nameEn : item.technique.nameZh}`}
        onCompositionStart={() => { composingRef.current = true }}
        onCompositionEnd={() => { composingRef.current = false }}
        onChange={e => setVal(e.target.value)}
        onKeyDown={e => {
          if (composingRef.current || e.nativeEvent.isComposing) return
          if (e.key === 'Enter' && val.trim()) {
            e.preventDefault()
            mutation.mutate(val.trim())
          }
        }}
      />
      <Button size="sm" variant="secondary" disabled={disabled || mutation.isPending || !val.trim()} onClick={() => val.trim() && mutation.mutate(val.trim())}>
        <Plus />
      </Button>
    </div>
  )
}

export function TaxonomyProposals() {
  const { locale, t } = useLocale()
  const c = useAdminCopy()
  const notify = useToast()
  const client = useQueryClient()
  const taxonomy = useTaxonomySnapshot()

  const [tab, setTab] = useState<CurationTab>('proposals')
  const [dictFilter, setDictFilter] = useState<DictFilter>('ALL')
  const [dictDomain, setDictDomain] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [resolvedOpen, setResolvedOpen] = useState(false)
  const [declineTarget, setDeclineTarget] = useState<TechniqueDto | null>(null)
  const [declineReason, setDeclineReason] = useState('')
  const [editorState, setEditorState] = useState<{ mode: 'create' } | { mode: 'edit'; item: CurationTechniqueItem } | null>(null)

  const curation = useQuery({
    queryKey: ['taxonomy', 'curation'],
    queryFn: ({ signal }) => taxonomyApi.curationWorkspace(signal),
    gcTime: 0,
    retry: false,
  })
  const proposalsFallback = useQuery({
    queryKey: ['taxonomy', 'proposals'],
    queryFn: ({ signal }) => adminApi.proposals(signal),
    enabled: !curation.data,
    gcTime: 0,
    retry: false,
  })

  function refreshAll() {
    void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
    void client.invalidateQueries({ queryKey: ['taxonomy', 'curation'] })
    void client.invalidateQueries({ queryKey: ['taxonomy', 'proposals'] })
  }

  const decision = useMutation({
    mutationFn: async (action:
      | { kind: 'approve'; id: string }
      | { kind: 'reject'; id: string; reason?: string }
      | { kind: 'merge'; id: string; targetId: string }
      | { kind: 'reopen'; id: string }
      | { kind: 'restore'; id: string }) => {
      switch (action.kind) {
        case 'approve': return taxonomyApi.approve(action.id)
        case 'reject': return taxonomyApi.reject(action.id, action.reason)
        case 'merge': return taxonomyApi.merge(action.id, { targetId: action.targetId, attachDemoAsset: true })
        case 'reopen': return taxonomyApi.reopen(action.id)
        case 'restore': return taxonomyApi.restore(action.id)
      }
    },
    onSuccess: (_result, variables) => {
      refreshAll()
      setDeclineTarget(null)
      setDeclineReason('')
      notify({ text: variables.kind === 'reopen' ? c.reopened : c.reviewed })
    },
  })

  const domains = taxonomy.data?.domains ?? []
  const domainById = useMemo(
    () => new Map(domains.map(d => [d.id, locale === 'en' ? d.nameEn : d.nameZh])),
    [domains, locale],
  )

  const pendingItems: ProposalCurationItem[] = useMemo(() => {
    if (curation.data) return curation.data.pendingProposals
    return (proposalsFallback.data?.items ?? []).map(item => ({
      technique: item,
      proposedByName: null,
      demoAsset: null,
      declineReason: null,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      similarMatches: [],
    }))
  }, [curation.data, proposalsFallback.data])

  const resolvedItems = curation.data?.resolvedProposals ?? []
  const allManaged = curation.data?.techniques ?? []
  const allActiveDtos = useMemo(
    () => (allManaged.length ? allManaged.map(i => i.technique) : (taxonomy.data?.techniques ?? [])),
    [allManaged, taxonomy.data?.techniques],
  )

  const health = curation.data?.health ?? {
    pendingCount: pendingItems.length,
    activeCount: allActiveDtos.filter(x => x.status === 'ACTIVE').length,
    deprecatedCount: allActiveDtos.filter(x => x.status === 'DEPRECATED').length,
    promotedDemoCount: 0,
    aliasCount: allActiveDtos.reduce((acc, x) => acc + x.aliasesZh.length + x.aliasesEn.length, 0),
    zeroAssetActiveCount: 0,
  }

  const normalizedSearch = searchQuery.normalize('NFKC').trim().toLowerCase()
  const filteredManaged = useMemo(() => {
    return allManaged.filter(entry => {
      const tech = entry.technique
      if (dictDomain && tech.domainId !== dictDomain) return false
      if (tab === 'synonyms' && tech.status !== 'ACTIVE') return false
      if (tab === 'dictionary') {
        if (dictFilter === 'ACTIVE' && tech.status !== 'ACTIVE') return false
        if (dictFilter === 'DEPRECATED' && tech.status !== 'DEPRECATED') return false
        if (dictFilter === 'HAS_DEMO' && !entry.demoAsset) return false
        if (dictFilter === 'ZERO_ASSETS' && (tech.status !== 'ACTIVE' || entry.confirmedAssetCount > 0)) return false
      }
      if (!normalizedSearch) return true
      const hay = [tech.code, tech.nameZh, tech.nameEn, ...tech.aliasesZh, ...tech.aliasesEn].join(' ').toLowerCase()
      return hay.includes(normalizedSearch)
    })
  }, [allManaged, dictDomain, tab, dictFilter, normalizedSearch])

  const labelOf = (tech: TechniqueDto) => (locale === 'en' ? tech.nameEn : tech.nameZh)

  return (
    <div className="admin-body">
      <div className="cur-signals" role="group" aria-label={c.taxonomy}>
        <button
          type="button"
          className="cur-signal"
          aria-pressed={tab === 'proposals'}
          onClick={() => setTab('proposals')}
        >
          <span className="cur-signal-k">{c.sigPending}</span>
          <span className="cur-signal-v">{health.pendingCount}</span>
          <span className="cur-signal-sub">{c.sigPendingHint}</span>
        </button>
        <button
          type="button"
          className="cur-signal"
          aria-pressed={tab === 'synonyms'}
          onClick={() => setTab('synonyms')}
        >
          <span className="cur-signal-k">{c.sigSynonyms}</span>
          <span className="cur-signal-v">{health.aliasCount}</span>
          <span className="cur-signal-sub">{c.sigSynonymsHint(health.zeroAssetActiveCount)}</span>
        </button>
        <button
          type="button"
          className="cur-signal"
          aria-pressed={tab === 'dictionary' && dictFilter !== 'HAS_DEMO'}
          onClick={() => { setTab('dictionary'); setDictFilter('ACTIVE') }}
        >
          <span className="cur-signal-k">{c.sigActive}</span>
          <span className="cur-signal-v">{health.activeCount}</span>
          <span className="cur-signal-sub">{c.sigActiveHint(health.deprecatedCount)}</span>
        </button>
        <button
          type="button"
          className="cur-signal"
          aria-pressed={tab === 'dictionary' && dictFilter === 'HAS_DEMO'}
          onClick={() => { setTab('dictionary'); setDictFilter('HAS_DEMO') }}
        >
          <span className="cur-signal-k">{c.sigDemos}</span>
          <span className="cur-signal-v">{health.promotedDemoCount}</span>
          <span className="cur-signal-sub">{c.sigDemosHint}</span>
        </button>
      </div>

      <section className="access-card">
        <div className="cur-bar">
          <div className="cur-tabs" role="group" aria-label={c.taxonomy}>
            <button type="button" aria-pressed={tab === 'proposals'} onClick={() => setTab('proposals')}>
              <span>{c.tabProposals}</span>
              {health.pendingCount > 0 && <span className="cur-tab-badge">{health.pendingCount}</span>}
            </button>
            <button type="button" aria-pressed={tab === 'synonyms'} onClick={() => setTab('synonyms')}>
              <span>{c.tabSynonyms}</span>
            </button>
            <button type="button" aria-pressed={tab === 'dictionary'} onClick={() => setTab('dictionary')}>
              <span>{c.tabDictionary}</span>
            </button>
          </div>
          <Button variant="primary" size="sm" onClick={() => setEditorState({ mode: 'create' })}>
            <Plus />{c.newTechnique}
          </Button>
        </div>

        {decision.isError && <p role="alert" className="error">{t('request_failed')}</p>}
        {decision.isSuccess && <p role="status">{c.reviewed}</p>}
        {taxonomy.isError && <QueryState query={taxonomy} />}

        {tab === 'proposals' && (
          <>
            <h2><Tags />{c.proposals}</h2>
            {!pendingItems.length ? (
              curation.isPending && proposalsFallback.isPending
                ? <QueryState query={proposalsFallback} />
                : <p className="access-muted">{c.noPending}</p>
            ) : pendingItems.map(entry => {
              const item = entry.technique
              const topSimilar = entry.similarMatches.find(m => m.tier === 'EXACT' || m.tier === 'HIGH')
              const domLabel = domainById.get(item.domainId)
              return (
                <article className="admin-proposal" key={item.id}>
                  <div className="admin-proposal-top">
                    <div className="admin-proposal-main">
                      <small className="access-muted">
                        {item.code}{domLabel ? ` · ${domLabel}` : ''}
                        {entry.proposedByName ? ` · ${c.proposedBy(entry.proposedByName)}` : ''}
                        {entry.demoAsset ? ` · ${c.demoBadge(entry.demoAsset.code)}` : ''}
                      </small>
                      <h3>{item.nameZh} · {item.nameEn}</h3>
                      <p>{summary(item, locale)}</p>
                    </div>
                    <div className="access-row">
                      {topSimilar ? (
                        <>
                          <Button
                            variant="primary"
                            disabled={decision.isPending}
                            onClick={() => decision.mutate({ kind: 'merge', id: item.id, targetId: topSimilar.technique.id })}
                          >
                            <GitMerge />{c.mergeInto(labelOf(topSimilar.technique))}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={decision.isPending}
                            onClick={() => decision.mutate({ kind: 'approve', id: item.id })}
                          >
                            {c.approveDistinct}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="primary"
                          disabled={decision.isPending}
                          onClick={() => decision.mutate({ kind: 'approve', id: item.id })}
                        >
                          {c.approve}
                        </Button>
                      )}
                      <Button
                        variant="danger"
                        disabled={decision.isPending}
                        onClick={() => { setDeclineTarget(item); setDeclineReason('') }}
                      >
                        {c.reject}
                      </Button>
                    </div>
                  </div>

                  {topSimilar && (
                    <div className="cur-compare">
                      <div className="cur-compare-hd">
                        <AlertTriangle style={{ width: 14, height: 14 }} />
                        <span>{c.similarDetected}</span>
                      </div>
                      <div className="cur-compare-grid">
                        <div className="cur-compare-col">
                          <small>{c.proposedCol} · {item.code}</small>
                          <strong>{item.nameZh} · {item.nameEn}</strong>
                          <p>{summary(item, locale) || '—'}</p>
                        </div>
                        <div className="cur-compare-col">
                          <small>{c.existingCol} · {topSimilar.technique.code}</small>
                          <strong>{topSimilar.technique.nameZh} · {topSimilar.technique.nameEn}</strong>
                          <p>{summary(topSimilar.technique, locale) || '—'}</p>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              )
            })}

            {resolvedItems.length > 0 && (
              <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
                <button
                  type="button"
                  className="cur-resolved-toggle"
                  aria-expanded={resolvedOpen}
                  onClick={() => setResolvedOpen(v => !v)}
                >
                  <ChevronDown style={{ width: 14, height: 14, transform: resolvedOpen ? 'rotate(180deg)' : undefined, transition: 'transform .15s var(--ease-out)' }} />
                  <span>{c.resolvedHistory(resolvedItems.length)}</span>
                </button>
                {resolvedOpen && (
                  <div className="cur-dict-list" style={{ marginTop: 10 }}>
                    {resolvedItems.map(entry => {
                      const item = entry.technique
                      return (
                        <div key={item.id} className="cur-dict-row">
                          <div className="cur-dict-main">
                            <div className="cur-dict-head">
                              <span className="tx-picker-code">{item.code}</span>
                              <strong>{item.nameZh} · {item.nameEn}</strong>
                              <span className="tx-status" data-status={item.status}>{item.status}</span>
                            </div>
                            {entry.declineReason && (
                              <div className="cur-dict-meta"><span>{entry.declineReason}</span></div>
                            )}
                          </div>
                          {item.status === 'DEPRECATED' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={decision.isPending}
                              onClick={() => decision.mutate({ kind: 'reopen', id: item.id })}
                            >
                              <RotateCcw />{c.reopen}
                            </Button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {(tab === 'synonyms' || tab === 'dictionary') && (
          <>
            <div className="cur-filters">
              <Input
                value={searchQuery}
                placeholder={c.searchDict}
                aria-label={c.searchDict}
                onChange={e => setSearchQuery(e.target.value)}
              />
              <Select value={dictDomain} aria-label={c.allDomains} onChange={e => setDictDomain(e.target.value)}>
                <option value="">{c.allDomains}</option>
                {domains.map(d => (
                  <option key={d.id} value={d.id}>{locale === 'en' ? d.nameEn : d.nameZh}</option>
                ))}
              </Select>
              {tab === 'dictionary' && (
                <div className="cur-filter-pills" role="group">
                  {([
                    ['ALL', c.filterAll],
                    ['ACTIVE', c.filterActive],
                    ['HAS_DEMO', c.filterDemo],
                    ['ZERO_ASSETS', c.filterZero],
                    ['DEPRECATED', c.filterDeprecated],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className="capture-cue"
                      aria-pressed={dictFilter === key}
                      onClick={() => setDictFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {curation.isPending ? (
              <QueryState query={curation} />
            ) : (
              <div className="cur-dict-list">
                {filteredManaged.map(entry => {
                  const tech = entry.technique
                  const aliases = [...tech.aliasesZh, ...tech.aliasesEn]
                  return (
                    <div key={tech.id} className="cur-dict-row">
                      <div className="cur-dict-main">
                        <div className="cur-dict-head">
                          <span className="tx-picker-code">{tech.code}</span>
                          <strong>{tech.nameZh} · {tech.nameEn}</strong>
                          <span className="tx-status" data-status={tech.status}>{tech.status}</span>
                          {entry.demoAsset && (
                            <span className="gl-demo-badge">
                              <Award /><span>{c.demoBadge(entry.demoAsset.code)}</span>
                            </span>
                          )}
                        </div>
                        <div className="cur-dict-meta">
                          {domainById.get(tech.domainId) && <span>{domainById.get(tech.domainId)}</span>}
                          <span>{c.assetsCount(entry.confirmedAssetCount)}</span>
                          <span>{c.aliasesCount(aliases.length)}</span>
                          {aliases.length > 0 && <span>{aliases.slice(0, 6).join(' · ')}</span>}
                        </div>
                        {tab === 'synonyms' && <SynonymQuickAdd item={entry} />}
                      </div>
                      <div className="access-row">
                        {tech.status === 'DEPRECATED' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={decision.isPending}
                            onClick={() => decision.mutate({ kind: 'restore', id: tech.id })}
                          >
                            <RotateCcw />{c.restoreEntry}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditorState({ mode: 'edit', item: entry })}
                        >
                          <Pencil />{c.editEntry}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </section>

      {declineTarget && (
        <Dialog
          open
          title={c.declineTitle(labelOf(declineTarget))}
          layer="elevated"
          className="tx-dialog-md"
          onClose={() => { if (!decision.isPending) setDeclineTarget(null) }}
        >
          <div className="tx-form">
            <div className="capture-cues">
              {c.declinePresets.map(preset => (
                <button
                  key={preset}
                  type="button"
                  className="capture-cue"
                  onClick={() => setDeclineReason(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
            <Textarea
              rows={3}
              placeholder={c.declinePlaceholder}
              value={declineReason}
              onChange={e => setDeclineReason(e.target.value)}
            />
            <div className="tx-footer">
              <div className="tx-footer-right">
                <Button variant="ghost" disabled={decision.isPending} onClick={() => setDeclineTarget(null)}>
                  {c.cancel}
                </Button>
                <Button
                  variant="danger-solid"
                  disabled={decision.isPending}
                  onClick={() => decision.mutate({
                    kind: 'reject',
                    id: declineTarget.id,
                    ...(declineReason.trim() && { reason: declineReason.trim() }),
                  })}
                >
                  {c.confirmDecline}
                </Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {editorState && (
        <TechniqueEditorDialog
          open
          mode={editorState.mode}
          technique={editorState.mode === 'edit' ? editorState.item.technique : undefined}
          initialDemo={editorState.mode === 'edit' ? editorState.item.demoAsset : null}
          domains={domains}
          techniques={allActiveDtos}
          onClose={() => setEditorState(null)}
          onSaved={() => refreshAll()}
          onMerged={() => refreshAll()}
        />
      )}
    </div>
  )
}
