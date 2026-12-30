import type { DomainDto, TechniqueDto } from '@glim/contracts'
import { useQuery } from '@tanstack/react-query'
import { Award, BookOpen, Columns2, Copy, Pencil, Plus, ShoppingBasket } from 'lucide-react'
import { useContext, useState } from 'react'
import { flashCopyButton, GlimCopyIcon } from '../../components/ui/GlimCopyIcon.js'
import { AppShellContext } from '../../layouts/AppShell.js'
import { discoveryApi, type TechniqueDetail } from '../search/api.js'
import { names, summary, useCopy } from '../search/copy.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { ProposeTechniqueDialog, TechniqueEditorDialog } from '../taxonomy/index.js'
import { MediaCanvas, type GalleryActions } from './AssetCard.js'

export function ProposeTag({
  domains, domainId, compact, techniques,
}: {
  domains: DomainDto[]
  domainId?: string | undefined
  compact?: boolean
  techniques?: readonly TechniqueDto[]
}) {
  const { copy } = useCopy()
  const [open, setOpen] = useState(false)
  return <>
    <button
      type="button"
      className="gl-pill"
      title={copy.propose}
      aria-label={copy.propose}
      onClick={() => setOpen(true)}
    >
      <Plus />{!compact && copy.propose}
    </button>
    {open && (
      <ProposeTagDialog
        domains={domains}
        domainId={domainId}
        techniques={techniques}
        onClose={() => setOpen(false)}
      />
    )}
  </>
}

export function ProposeTagDialog({
  domains, domainId, techniques, onClose,
}: {
  domains: DomainDto[]
  domainId?: string | undefined
  techniques?: readonly TechniqueDto[] | undefined
  onClose: () => void
}) {
  const shell = useContext(AppShellContext)
  const snapshot = useTaxonomySnapshot()
  const list = techniques ?? snapshot.data?.techniques ?? []
  return (
    <ProposeTechniqueDialog
      open
      domains={domains}
      techniques={list}
      role={shell?.user.role ?? 'MEMBER'}
      context={{ domainId }}
      layer="base"
      onClose={onClose}
      onUseExisting={tech => shell?.onSelectTechnique(tech.id)}
    />
  )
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

const VISIBLE_ALIASES = 4

export function InlineSmartTagBar({
  technique, techniques, domains, onSelectTechnique,
  onSelectAsset, onToggleBasket, onToggleTechniqueBasket, initialDrawer,
}: InlineSmartTagBarProps) {
  const { locale, t, copy } = useCopy()
  const [drawer, setDrawer] = useState<Drawer | null>(initialDrawer ?? null)
  const [aliasesExpanded, setAliasesExpanded] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [message, setMessage] = useState('')
  const detail = useQuery({
    queryKey: ['technique', technique.id],
    queryFn: ({ signal }) => discoveryApi<TechniqueDetail>(`/techniques/${technique.id}`, signal),
    retry: false, gcTime: 0,
  })
  const data = detail.isError ? undefined : detail.data
  const promotedDemo = data?.demoAsset ?? null
  const demo = promotedDemo ?? data?.examples[0]?.asset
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
  const guideText = locale === 'en'
    ? technique.implementationGuideEn || technique.implementationGuideZh
    : technique.implementationGuideZh || technique.implementationGuideEn
  const summaryText = summary(technique, locale)
  const fullSpecText = [
    `[${technique.code}] ${technique.nameZh} / ${technique.nameEn}`,
    summaryText && `${locale === 'en' ? 'When to use' : '适用场景'}: ${summaryText}`,
    snippet && `${locale === 'en' ? 'Prompt cue' : 'AI 提示词'}: ${snippet}`,
    guideText && `${locale === 'en' ? 'Implementation' : '实现方法'}: ${guideText}`,
  ].filter(Boolean).join('\n')

  const allAliases = [...new Set([...technique.aliasesZh, ...technique.aliasesEn].filter(Boolean))]
  const shownAliases = aliasesExpanded ? allAliases : allAliases.slice(0, VISIBLE_ALIASES)
  const hiddenAliasCount = Math.max(0, allAliases.length - VISIBLE_ALIASES)

  async function copyText(text: string, btn: HTMLElement | null) {
    try {
      await navigator.clipboard.writeText(text)
      flashCopyButton(btn)
      setMessage(copy.copied)
    } catch {
      setMessage(t('request_failed'))
    }
  }

  return (
    <section className="gl-knowledge" aria-label={primary}>
      <div className="gl-overview" data-comparing={drawer === 'compare'}>
        {drawer !== 'compare' && (
          <div className="gl-demo">
            {demo ? <MediaCanvas asset={demo} ratio="16 / 10" /> : <span>{technique.code}</span>}
          </div>
        )}
        <div className="gl-definition">
          <div className="gl-def-head">
            <h2>{primary} {secondary !== primary && <small>{secondary}</small>}</h2>
            {promotedDemo && (
              <button
                type="button"
                className="gl-demo-badge"
                disabled={!onSelectAsset}
                onClick={() => onSelectAsset?.(promotedDemo.id)}
              >
                <Award />
                <span>{locale === 'en' ? `Demo #${promotedDemo.code}` : `团队示范 #${promotedDemo.code}`}</span>
              </button>
            )}
          </div>
          {allAliases.length > 0 && (
            <div className="gl-alias-row">
              <small>{shownAliases.join(' · ')}</small>
              {hiddenAliasCount > 0 && (
                <button
                  type="button"
                  className="gl-alias-more"
                  aria-expanded={aliasesExpanded}
                  onClick={() => setAliasesExpanded(v => !v)}
                >
                  {aliasesExpanded ? (locale === 'en' ? 'Less' : '收起') : `+${hiddenAliasCount}`}
                </button>
              )}
            </div>
          )}
          {drawer !== 'compare' && <p>{summaryText}</p>}
        </div>
        <div className="gl-line gl-tag-actions">
          <button
            className="gl-pill glim-cp-btn"
            disabled={!snippet}
            title={copy.prompt}
            aria-label={copy.prompt}
            onClick={event => void copyText(snippet, event.currentTarget)}
          >
            <GlimCopyIcon />
          </button>
          {(onToggleTechniqueBasket || (demo && onToggleBasket)) && (
            <button
              className="gl-pill"
              onClick={() => {
                if (onToggleTechniqueBasket) onToggleTechniqueBasket(technique.id)
                else if (demo) onToggleBasket?.(demo.id, demo)
              }}
              title={copy.basket}
              aria-label={copy.basket}
            >
              <ShoppingBasket />
            </button>
          )}
          <button
            className="gl-pill"
            aria-expanded={drawer === 'compare'}
            disabled={!similar.length}
            aria-label={copy.compare}
            title={copy.compare}
            onClick={() => setDrawer(toggleDrawer(drawer, 'compare'))}
          >
            <Columns2 /><span>{locale === 'en' ? 'Compare' : '易混对比'}</span>
          </button>
          <button
            className="gl-pill"
            aria-expanded={drawer === 'guide'}
            aria-label={copy.guide}
            title={copy.guide}
            onClick={() => setDrawer(toggleDrawer(drawer, 'guide'))}
          >
            <BookOpen /><span>{locale === 'en' ? 'Guide' : '实现方法'}</span>
          </button>
          <div className="gl-tag-secondary">
            <ProposeTag compact domains={domains} domainId={technique.domainId} techniques={techniques} />
            {data?.canManageTaxonomy && (
              <button
                type="button"
                className="gl-pill"
                title={locale === 'en' ? 'Edit entry' : '编辑词条'}
                aria-label={locale === 'en' ? 'Edit entry' : '编辑词条'}
                onClick={() => setEditorOpen(true)}
              >
                <Pencil /><span>{locale === 'en' ? 'Edit' : '编辑'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {message && <p role="status">{message}</p>}
      {detail.isError && <button className="gl-pill" onClick={() => void detail.refetch()}>{t('retry')}</button>}

      {drawer === 'compare' && comparison && (
        <section className="gl-compare-panel">
          <div className="gl-compare-tabs" role="group" aria-label={copy.compare}>
            {similar.map(({ target: item }) => (
              <button
                className="gl-pill"
                key={item.id}
                aria-pressed={item.id === targetId}
                onClick={() => setComparisonId(item.id)}
              >
                {names(item, locale)[0]}
              </button>
            ))}
          </div>
          <div className="gl-comparison gl-pair">
            <p className="gl-distinction">
              {locale === 'en'
                ? comparison.comparisonNoteEn || comparison.comparisonNoteZh
                : comparison.comparisonNoteZh || comparison.comparisonNoteEn}
            </p>
            {[technique, comparison.target].map((item, i) => {
              const preview = i === 0 ? data?.demoAsset : !target.isError && target.data?.demoAsset
              return (
                <div key={item.id} className="gl-pair-item">
                  <div className="gl-demo">
                    {preview
                      ? <MediaCanvas asset={preview} ratio="16 / 10" />
                      : <span>{i === 1 && target.isPending ? copy.loading : copy.missing}</span>}
                  </div>
                  <div>
                    <h3>
                      {i === 0 ? primary : (
                        <button className="gl-link" onClick={() => onSelectTechnique(item.id)}>
                          {names(item, locale)[0]}
                        </button>
                      )}
                    </h3>
                    <p>{summary(item, locale)}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {drawer === 'guide' && (
        <div className="gl-guide-wrap">
          <div className="gl-guide-cards">
            <div className="gl-guide-card">
              <span className="gl-guide-k">{locale === 'en' ? 'When to use it' : '适用场景'}</span>
              <p>{summaryText || copy.missing}</p>
            </div>
            <div className="gl-guide-card">
              <div className="gl-guide-card-hd">
                <span className="gl-guide-k">{locale === 'en' ? 'How to ask an AI' : '如何向 AI 描述'}</span>
                <div className="gl-guide-copy-row">
                  <button
                    type="button"
                    className="gl-pill sm"
                    disabled={!snippet}
                    onClick={event => void copyText(snippet, event.currentTarget)}
                  >
                    <Copy /><span>{locale === 'en' ? 'Copy one-liner' : '复制一句话'}</span>
                  </button>
                  <button
                    type="button"
                    className="gl-pill sm"
                    disabled={!fullSpecText}
                    onClick={event => void copyText(fullSpecText, event.currentTarget)}
                  >
                    <Copy /><span>{locale === 'en' ? 'Copy full spec' : '复制完整规格'}</span>
                  </button>
                </div>
              </div>
              <p>{snippet || copy.missing}</p>
            </div>
          </div>

          <div className="gl-comparison">
            {(['Zh', 'En'] as const).map(lang => (
              <div key={lang} lang={lang === 'Zh' ? 'zh-CN' : 'en'}>
                <strong>{technique[`name${lang}`]}</strong>
                <p>{technique[`implementationGuide${lang}`] || copy.missing}</p>
                <blockquote>{technique[`promptSnippet${lang}`] || copy.missing}</blockquote>
              </div>
            ))}
            {!!related.length && (
              <div className="gl-line">
                {copy.related}
                {related.map(({ target: item }) => (
                  <button key={item.id} className="gl-pill" onClick={() => onSelectTechnique(item.id)}>
                    {names(item, locale)[0]}
                  </button>
                ))}
              </div>
            )}
            {!!data?.examples.length && (
              <div className="gl-line">
                {copy.examples}
                {data.examples.map(({ asset, annotation }) => (
                  <button
                    className="gl-pill"
                    key={annotation.id}
                    disabled={!onSelectAsset}
                    onClick={() => onSelectAsset?.(asset.id)}
                  >
                    {asset.title || asset.code}
                    {annotation.scopeType === 'TIME_RANGE' && ` · ${annotation.startMs}–${annotation.endMs} ms`}
                    {annotation.region && ` · ${annotation.region.label || [annotation.region.x, annotation.region.y,
                      annotation.region.width, annotation.region.height].map(value => Math.round(100 * value) + '%').join(' ')}`}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {editorOpen && data?.canManageTaxonomy && (
        <TechniqueEditorDialog
          open
          mode="edit"
          technique={technique}
          initialDemo={promotedDemo ? {
            id: promotedDemo.id, code: promotedDemo.code, title: promotedDemo.title,
            mediaType: promotedDemo.mediaType, currentVersion: promotedDemo.currentVersion,
          } : null}
          initialRelations={data.relations}
          domains={domains}
          techniques={techniques}
          onClose={() => setEditorOpen(false)}
          onMerged={merged => onSelectTechnique(merged.id)}
        />
      )}
    </section>
  )
}
