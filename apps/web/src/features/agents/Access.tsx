import type { AuditLogDto } from '@glim/contracts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { useLocale } from '../../i18n/locale.js'
import { ClipboardCopyFallbackDialog, copyTextWithFallback } from '../detail/index.js'
import { loadGrants, revokeGrant } from './api.js'
import { useAgentCopy } from './copy.js'
import './access.css'

export function CopyButton({ value, label }: { value: string; label: string }) {
  const c = useAgentCopy()
  const [manual, show] = useState(false)
  const [copied, setCopied] = useState(false)
  async function copy() {
    setCopied(await copyTextWithFallback(value, () => show(true)))
  }
  return <>
    <Button size="sm" aria-label={c.copy + ' ' + label} onClick={() => void copy()}>
      {copied ? <Check /> : <Copy />}<span aria-live="polite">{copied ? c.copied : c.copy}</span>
    </Button>
    {manual && <ClipboardCopyFallbackDialog text={value} onClose={() => show(false)} onCopied={() => setCopied(true)} />}
  </>
}

export function QueryState({ query }: {
  query: { isError: boolean; isPending: boolean; refetch: () => Promise<unknown> }
}) {
  const { t } = useLocale()
  const c = useAgentCopy()
  if (query.isError) return <p role="alert" className="error">{t('request_failed')}{' '}
    <Button size="sm" onClick={() => void query.refetch()}>{t('retry')}</Button></p>
  return <p role="status" className="access-muted">{query.isPending ? c.loading : c.empty}</p>
}

export function Timestamp({ value }: { value: string }) {
  const { locale } = useLocale()
  return <time dateTime={value}>{new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}</time>
}

export function Grants({ team = false }: { team?: boolean }) {
  const c = useAgentCopy()
  const { t } = useLocale()
  const client = useQueryClient()
  const grants = useQuery({
    queryKey: ['grants', team ? 'team' : 'self'], queryFn: ({ signal }) => loadGrants(team, signal),
    retry: false, gcTime: 0,
  })
  const revoke = useMutation({
    mutationFn: revokeGrant, retry: false,
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: ['grants'] }),
      client.invalidateQueries({ queryKey: ['agents', 'activity'] }),
    ]),
  })
  if (!grants.data?.length || grants.isError) return <QueryState query={grants} />
  return <>
    {revoke.isError && <p role="alert" className="error">{t('request_failed')}</p>}
    <div className="access-scroll"><table className="access-table">
      <thead><tr>{team && <th>{c.member}</th>}<th>{c.client}</th><th>{c.scopes}</th>
        <th>{c.created}</th><th>{c.last}</th><th>{c.status}</th><th>{c.action}</th></tr></thead>
      <tbody>{grants.data.map(grant => {
        const status = grant.revokedAt ? 'revoked' :
          grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now() ? 'expired' : 'active'
        return <tr key={grant.id}>
          {'userName' in grant && <td><strong>{grant.userName}</strong><small>{grant.userEmail}</small></td>}
          <td>{grant.clientName}</td>
          <td><div className="access-row">{grant.scopes.map(scope =>
            <code className="access-badge" key={scope}>{scope}</code>)}
            {grant.allowConfidentialRead && <span className="access-badge" data-tone="DENIED">{c.confidential}</span>}
          </div></td>
          <td><Timestamp value={grant.createdAt} /></td>
          <td>{grant.lastUsedAt ? <Timestamp value={grant.lastUsedAt} /> : c.never}</td>
          <td><span className="access-badge" data-tone={status}>{c[status]}</span>
            {grant.revokedAt && <small><Timestamp value={grant.revokedAt} /></small>}</td>
          <td>{status === 'active' && <Button size="sm" variant="danger" disabled={revoke.isPending}
            aria-label={c.revoke + ' ' + grant.clientName} onClick={() => revoke.mutate(grant.id)}>{c.revoke}</Button>}</td>
        </tr>
      })}</tbody>
    </table></div>
  </>
}

export function ActivityTable({ rows, audit = false }: { rows: AuditLogDto[]; audit?: boolean }) {
  const c = useAgentCopy()
  return <div className="access-scroll"><table className="access-table">
    <thead><tr><th>{c.time}</th>{audit && <th>{c.actor}</th>}<th>{c.action}</th><th>{c.resource}</th>
      <th>{c.outcome}</th>{audit && <th>{c.details}</th>}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>
      <td><Timestamp value={row.createdAt} /></td>
      {audit && <td>{row.actorType}<small>{row.actorUserId}</small></td>}
      <td><strong>{row.tool ?? row.action}</strong>{row.tool && <small>{row.action}</small>}</td>
      <td>{[row.resourceType, row.resourceId].filter(Boolean).join(' · ') || '—'}<small>{row.errorCode}</small></td>
      <td><span className="access-badge" data-tone={row.outcome} title={row.outcome}>{c[row.outcome]}</span></td>
      {audit && <td>{Object.entries(row.details ?? {}).map(([key, value]) =>
        <small key={key}>{key} · {String(value)}</small>)}</td>}
    </tr>)}</tbody>
  </table></div>
}
