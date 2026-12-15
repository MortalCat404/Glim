import type { DomainDto, TechniqueDto } from '@glim/contracts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Columns2, Copy, GitMerge, Plus, ShoppingBasket } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Select } from '../../components/ui/Select.js'
import { Input } from '../../components/ui/Input.js'
import { Textarea } from '../../components/ui/Textarea.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { discoveryApi, type TechniqueDetail } from '../search/api.js'
import { names, summary, useCopy } from '../search/copy.js'
import { invalidateDiscovery } from '../search/useDomainEventsInvalidation.js'
import { MediaCanvas, type GalleryActions } from './AssetCard.js'

export function ProposeTag({ domains, domainId, compact }: { domains: DomainDto[]; domainId?: string | undefined; compact?: boolean }) {
  const { copy } = useCopy()
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="gl-pill" title={copy.propose} aria-label={copy.propose}
      onClick={() => setOpen(true)}>
      <Plus />{!compact && copy.propose}
    </button>
    {open && <ProposeTagDialog domains={domains} domainId={domainId} onClose={() => setOpen(false)} />}
  </>
}

export function ProposeTagDialog({ domains, domainId, onClose }: {
  domains: DomainDto[]; domainId?: string | undefined; onClose: () => void
}) {
  const { locale, copy, t } = useCopy()
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: (body: object) => discoveryApi<TechniqueDto>('/techniques/propose', undefined, body),
    onSuccess: () => invalidateDiscovery(client, 'TAXONOMY_CHANGED'),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const body = Object.fromEntries(Array.from(values, ([key, value]) => [key, String(value).trim()])
      .filter(([, value]) => value))
    if (!body.nameZh && !body.nameEn) {
      event.currentTarget.querySelector('input')?.focus()
      return
    }
    mutation.mutate(body)
  }
  return <Dialog title={copy.propose} open onClose={onClose}>
    {mutation.isSuccess ? <p role="status">{copy.submitted}</p> : <form className="gl-form" onSubmit={submit}>
      <label className="field">{t('domains')}<Select name="domainId" defaultValue={domainId} required>
        {domains.map(domain => <option key={domain.id} value={domain.id}>{t(domain.slug)}</option>)}
      </Select></label>
      <label className="field">{copy.nameZh}<Input name="nameZh" maxLength={120} /></label>
      <label className="field">{copy.nameEn}<Input name="nameEn" maxLength={120} /></label>
      <small>{copy.languageHint}</small>
      <label className="field">{copy.description}<Textarea name={locale === 'en' ? 'summaryEn' : 'summaryZh'} maxLength={2000} /></label>
      {mutation.isError && <p role="alert">{t('request_failed')}</p>}
      <button type="submit" className="btn primary" disabled={mutation.isPending}>{copy.submit}</button>
    </form>}
  </Dialog>
}

function MergeTag({ technique, techniques, onSelect }: {
  technique: TechniqueDto; techniques: TechniqueDto[]; onSelect: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { t, locale, copy } = useCopy()
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: (targetId: string) => discoveryApi<TechniqueDto>('/techniques/merge', undefined, {
      sourceId: technique.id, targetId,
    }),
    onSuccess: target => {
      setOpen(false)
      onSelect(target.id)
      void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
    },
  })
  return <>
    <button className="gl-pill" title={copy.merge} aria-label={copy.merge}
      onClick={() => { mutation.reset(); setOpen(true) }}><GitMerge /></button>
    <Dialog title={copy.merge} open={open} onClose={() => setOpen(false)}>
      <form className="gl-form" onSubmit={event => {
        event.preventDefault()
        mutation.mutate(String(new FormData(event.currentTarget).get('targetId')))
      }}>
        <strong>{names(technique, locale)[0]}</strong>
        <label className="field">{copy.destination}<Select required name="targetId" defaultValue="">
          <option value="" disabled>—</option>
          {techniques.filter(row => row.id !== technique.id && row.status === 'ACTIVE').map(row =>
            <option key={row.id} value={row.id}>{names(row, locale)[0]} · {row.code}</option>)}
        </Select></label>
        <p>{copy.mergeHint}</p>
        {mutation.isError && <p role="alert">{t('request_failed')}</p>}
        <button className="btn primary" type="submit" disabled={mutation.isPending}>{copy.confirm}</button>
      </form>
    </Dialog>
  </>
}

type Drawer = 'compare' | 'guide'
export function toggleDrawer(current: Drawer | null, next: Drawer) {
  return current === next ? null : next
}

export interface InlineSmartTagBarProps {
  initialDrawer?: Drawer
  technique: TechniqueDto
  techniques: TechniqueDto[]
  domains: DomainDto[]
  onSelectTechnique: (id: string) => void
  onSelectAsset?: ((id: string) => void) | undefined
  onToggleBasket?: GalleryActions['onToggleBasket']
  onToggleTechniqueBasket?: ((id: string) => void) | undefined
}

export function InlineSmartTagBar({ technique, techniques, domains, onSelectTechnique,
  onSelectAsset, onToggleBasket, onToggleTechniqueBasket, initialDrawer }: InlineSmartTagBarProps) {
  const { locale, t, copy } = useCopy()
  const [drawer, setDrawer] = useState<Drawer | null>(initialDrawer ?? null)
  const [message, setMessage] = useState('')
  const detail = useQuery({
    queryKey: ['technique', technique.id],
    queryFn: ({ signal }) => discoveryApi<TechniqueDetail>(`/techniques/${technique.id}`, signal),
    retry: false, gcTime: 0,
  })
  const data = detail.isError ? undefined : detail.data
  const demo = data?.demoAsset ?? data?.examples[0]?.asset
  const dedupe = (items: TechniqueDetail['relations']) =>
    [...new Map(items.map(row => [row.target.id, row] as const)).values()]
  const similar = dedupe(data?.relations.filter(row => row.type === 'CONFUSABLE') ?? [])
  const [comparisonId, setComparisonId] = useState<string>()
  const comparison = similar.find(row => row.target.id === comparisonId) ?? similar[0]
  const targetId = comparison?.target.id
  const target = useQuery({
    queryKey: ['technique', targetId], enabled: drawer === 'compare' && !!targetId,
    queryFn: ({ signal }) => discoveryApi<TechniqueDetail>(`/techniques/${targetId}`, signal),
    retry: false, gcTime: 0,
  })
  const related = dedupe(data?.relations.filter(row => row.type === 'RELATED') ?? [])
  const [primary, secondary] = names(technique, locale)
  const snippet = locale === 'en' ? technique.promptSnippetEn || technique.promptSnippetZh
    : technique.promptSnippetZh || technique.promptSnippetEn
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(snippet); setMessage(copy.copied) }
    catch { setMessage(t('request_failed')) }
  }
  return <section className="gl-knowledge" aria-label={primary}>
    <div className="gl-overview" data-comparing={drawer === 'compare'}>
      {drawer !== 'compare' && <div className="gl-demo">
        {demo ? <MediaCanvas asset={demo} ratio="16 / 10" />
          : <span>{technique.code}</span>}
      </div>}
      <div className="gl-definition">
        <h2>{primary} {secondary !== primary && <small>{secondary}</small>}</h2>
        <small>{[...technique.aliasesZh, ...technique.aliasesEn].join(' · ')}</small>
        {drawer !== 'compare' && <p>{summary(technique, locale)}</p>}
      </div>
      <div className="gl-line gl-tag-actions">
        <button className="gl-pill" disabled={!snippet} title={copy.prompt} aria-label={copy.prompt} onClick={copyPrompt}><Copy /></button>
        {(onToggleTechniqueBasket || (demo && onToggleBasket)) && <button className="gl-pill" onClick={() => {
          if (onToggleTechniqueBasket) onToggleTechniqueBasket(technique.id)
          else if (demo) onToggleBasket?.(demo.id, demo)
        }} title={copy.basket} aria-label={copy.basket}><ShoppingBasket /></button>}
        <button className="gl-pill" aria-expanded={drawer === 'compare'} disabled={!similar.length}
          aria-label={copy.compare} title={copy.compare} onClick={() => setDrawer(toggleDrawer(drawer, 'compare'))}>
          <Columns2 /><span>{locale === 'en' ? 'Compare' : '易混对比'}</span></button>
        <button className="gl-pill" aria-expanded={drawer === 'guide'}
          aria-label={copy.guide} title={copy.guide} onClick={() => setDrawer(toggleDrawer(drawer, 'guide'))}>
          <BookOpen /><span>{locale === 'en' ? 'Guide' : '实现方法'}</span></button>
        <div className="gl-tag-secondary">
          <ProposeTag compact domains={domains} domainId={technique.domainId} />
          {data?.canManageTaxonomy && <MergeTag technique={technique} techniques={techniques} onSelect={onSelectTechnique} />}
        </div>
      </div>
    </div>
    {message && <p role="status">{message}</p>}
    {detail.isError && <button className="gl-pill" onClick={() => void detail.refetch()}>{t('retry')}</button>}
    {drawer === 'compare' && comparison && <section className="gl-compare-panel">
      <div className="gl-compare-tabs" role="group" aria-label={copy.compare}>
        {similar.map(({ target: item }) => <button className="gl-pill" key={item.id}
          aria-pressed={item.id === targetId} onClick={() => setComparisonId(item.id)}>{names(item, locale)[0]}</button>)}
      </div>
      <div className="gl-comparison gl-pair">
        <p className="gl-distinction">{locale === 'en' ? comparison.comparisonNoteEn || comparison.comparisonNoteZh
          : comparison.comparisonNoteZh || comparison.comparisonNoteEn}</p>
        {[technique, comparison.target].map((item, i) => {
          const preview = i === 0 ? data?.demoAsset : !target.isError && target.data?.demoAsset
          return <div key={item.id} className="gl-pair-item">
            <div className="gl-demo">
              {preview ? <MediaCanvas asset={preview} ratio="16 / 10" />
                : <span>{i === 1 && target.isPending ? copy.loading : copy.missing}</span>}
            </div>
            <div>
              <h3>{i === 0 ? primary :
                <button className="gl-link" onClick={() => onSelectTechnique(item.id)}>{names(item, locale)[0]}</button>}</h3>
              <p>{summary(item, locale)}</p>
            </div>
          </div>
        })}
      </div>
    </section>}
    {drawer === 'guide' && <div className="gl-comparison">
      {(['Zh', 'En'] as const).map(lang => <div key={lang} lang={lang === 'Zh' ? 'zh-CN' : 'en'}>
        <strong>{technique[`name${lang}`]}</strong>
        <p>{technique[`implementationGuide${lang}`] || copy.missing}</p>
        <blockquote>{technique[`promptSnippet${lang}`] || copy.missing}</blockquote>
      </div>)}
      {!!related.length && <div className="gl-line">{copy.related}
        {related.map(({ target }) => <button key={target.id} className="gl-pill"
          onClick={() => onSelectTechnique(target.id)}>{names(target, locale)[0]}</button>)}
      </div>}
      {!!data?.examples.length && <div className="gl-line">{copy.examples}
        {data.examples.map(({ asset, annotation }) => <button className="gl-pill" key={annotation.id}
          disabled={!onSelectAsset} onClick={() => onSelectAsset?.(asset.id)}>
          {asset.title || asset.code}
          {annotation.scopeType === 'TIME_RANGE' && ` · ${annotation.startMs}–${annotation.endMs} ms`}
          {annotation.region && ` · ${annotation.region.label || [annotation.region.x, annotation.region.y,
            annotation.region.width, annotation.region.height].map(value => Math.round(100 * value) + '%').join(' ')}`}
        </button>)}
      </div>}
    </div>}
  </section>
}
