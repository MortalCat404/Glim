import { AuditActionSchema, AuditOutcomeSchema, type UserRole } from '@glim/contracts'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Cpu, KeyRound, ScrollText, Tags, Users } from 'lucide-react'
import { useState } from 'react'
import { PageHeader, PageShell } from '../../components/ui/PageShell.js'
import { Button } from '../../components/ui/Button.js'
import { Select } from '../../components/ui/Select.js'
import { useLocale } from '../../i18n/locale.js'
import { ActivityTable, Grants, QueryState } from '../agents/Access.js'
import { auditActionLabel, useAgentCopy } from '../agents/copy.js'
import { AiEngine } from './AiEngine.js'
import { TaxonomyProposals } from './TaxonomyProposals.js'
import { Members } from './Members.js'
import { loadAudit, type AuditFilters } from './api.js'
import { useAdminCopy } from './copy.js'
import './admin.css'

function AuditLog() {
  const c = useAdminCopy()
  const a = useAgentCopy()
  const { t, locale } = useLocale()
  const [filters, setFilters] = useState<AuditFilters>({ action: '', outcome: '' })
  const log = useInfiniteQuery({
    queryKey: ['admin', 'audit', filters], initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => loadAudit(filters, pageParam, signal),
    getNextPageParam: page => page.nextCursor, retry: false, gcTime: 0,
  })
  const rows = log.data?.pages.flatMap(page => page.items) ?? []
  return <section className="access-card">
    <h2><ScrollText />{c.audit}</h2>
    <div className="admin-form">
      <label className="field">{a.action}
        <Select value={filters.action} onChange={e =>
          setFilters({ ...filters, action: AuditActionSchema.safeParse(e.target.value).data ?? '' })}>
          <option value="">{c.anyAction}</option>
          {AuditActionSchema.options.map(action => <option key={action} value={action} title={action}>{auditActionLabel(action, locale)}</option>)}
        </Select>
      </label>
      <label className="field">{a.outcome}
        <Select value={filters.outcome} onChange={e =>
          setFilters({ ...filters, outcome: AuditOutcomeSchema.safeParse(e.target.value).data ?? '' })}>
          <option value="">{c.anyOutcome}</option>
          {AuditOutcomeSchema.options.map(outcome => <option key={outcome} value={outcome}>{a[outcome]}</option>)}
        </Select>
      </label>
    </div>
    {(!rows.length || log.isError && !log.isFetchNextPageError) ? <QueryState query={log} /> : <>
      <ActivityTable audit rows={rows} />
      {log.isFetchNextPageError && <p className="error" role="alert">{t('request_failed')}</p>}
      {log.hasNextPage && <Button disabled={log.isFetching} onClick={() => void log.fetchNextPage()}>{c.more}</Button>}
    </>}
  </section>
}

const tabs = { members: Users, taxonomy: Tags, grants: KeyRound, audit: ScrollText, ai: Cpu }
type Tab = keyof typeof tabs
const allTabs = Object.keys(tabs) as Tab[]

export function AdminPage({ currentUserId, role }: { currentUserId: string; role: UserRole }) {
  const { t } = useLocale()
  const c = useAdminCopy()
  const [selected, select] = useState<Tab>('members')
  if (role !== 'ADMIN' && role !== 'CURATOR') return null
  const tab = role === 'CURATOR' ? 'taxonomy' : selected
  const title = t(role === 'CURATOR' ? 'taxonomy' : 'admin')
  const visible: Tab[] = role === 'CURATOR' ? ['taxonomy'] : allTabs
  const singleColumn = visible.length === 1

  return <PageShell className="access-page admin-page">
    {singleColumn ? (
      <div className="admin-layout admin-layout--single">
        <PageHeader title={title} description={c.curationSubtitle} />
        <div className="admin-body">
          <TaxonomyProposals />
        </div>
      </div>
    ) : (
      <div className="admin-layout">
        <aside className="admin-nav-col">
          <PageHeader title={title} />
          <div className="admin-side-nav" role="group" aria-label={title}>
            {visible.map(name => {
              const Icon = tabs[name]
              return <button type="button" key={name} aria-pressed={name === tab}
                onClick={() => select(name)}><Icon aria-hidden="true" />{c[name]}</button>
            })}
          </div>
        </aside>
        <div className="admin-body">
          {tab === 'members' && <Members currentUserId={currentUserId} />}
          {tab === 'taxonomy' && <TaxonomyProposals />}
          {tab === 'grants' && <section className="access-card"><h2><KeyRound />{c.grants}</h2><Grants team /></section>}
          {tab === 'audit' && <AuditLog />}
          {tab === 'ai' && <AiEngine />}
        </div>
      </div>
    )}
  </PageShell>
}
