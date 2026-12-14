import { AuditActionSchema, AuditOutcomeSchema } from '@glim/contracts'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Cpu, KeyRound, ScrollText, Users } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { useLocale } from '../../i18n/locale.js'
import { ActivityTable, Grants, QueryState } from '../agents/Access.js'
import { useAgentCopy } from '../agents/copy.js'
import { AiEngine } from './AiEngine.js'
import { Members } from './Members.js'
import { loadAudit, type AuditFilters } from './api.js'
import { useAdminCopy } from './copy.js'
import './admin.css'

function AuditLog() {
  const c = useAdminCopy()
  const a = useAgentCopy()
  const { t } = useLocale()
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
        <select className="input" value={filters.action} onChange={e =>
          setFilters({ ...filters, action: AuditActionSchema.safeParse(e.target.value).data ?? '' })}>
          <option value="">{c.anyAction}</option>
          {AuditActionSchema.options.map(action => <option key={action}>{action}</option>)}
        </select>
      </label>
      <label className="field">{a.outcome}
        <select className="input" value={filters.outcome} onChange={e =>
          setFilters({ ...filters, outcome: AuditOutcomeSchema.safeParse(e.target.value).data ?? '' })}>
          <option value="">{c.anyOutcome}</option>
          {AuditOutcomeSchema.options.map(outcome => <option key={outcome} value={outcome}>{a[outcome]}</option>)}
        </select>
      </label>
    </div>
    {(!rows.length || log.isError && !log.isFetchNextPageError) ? <QueryState query={log} /> : <>
      <ActivityTable audit rows={rows} />
      {log.isFetchNextPageError && <p className="error" role="alert">{t('request_failed')}</p>}
      {log.hasNextPage && <Button disabled={log.isFetching} onClick={() => void log.fetchNextPage()}>{c.more}</Button>}
    </>}
  </section>
}

const tabs = { members: Users, grants: KeyRound, audit: ScrollText, ai: Cpu }

export function AdminPage({ currentUserId }: { currentUserId: string }) {
  const { t } = useLocale()
  const c = useAdminCopy()
  const [tab, select] = useState<keyof typeof tabs>('members')
  return <div className="page access-page">
    <h1>{t('admin')}</h1>
    <div className="access-tabs" role="group" aria-label={t('admin')}>
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map(name => {
        const Icon = tabs[name]
        return <button type="button" key={name} aria-pressed={name === tab}
          onClick={() => select(name)}><Icon />{c[name]}</button>
      })}
    </div>
    {tab === 'members' && <Members currentUserId={currentUserId} />}
    {tab === 'grants' && <section className="access-card"><h2><KeyRound />{c.grants}</h2><Grants team /></section>}
    {tab === 'audit' && <AuditLog />}
    {tab === 'ai' && <AiEngine />}
  </div>
}
