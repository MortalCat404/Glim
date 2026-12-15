import type { AuditLogDto } from '@glim/contracts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '../../components/ui/Badge.js'
import { Button } from '../../components/ui/Button.js'
import { useMediaQuery } from '../../lib/useMediaQuery.js'
import { useLocale } from '../../i18n/locale.js'
import { ClipboardCopyFallbackDialog, copyTextWithFallback } from '../detail/index.js'
import { loadGrants, revokeGrant } from './api.js'
import { auditActionLabel, resourceLabel, useAgentCopy } from './copy.js'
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
            <code className="status-badge" key={scope}>{scope}</code>)}
            {grant.allowConfidentialRead && <Badge tone="DENIED">{c.confidential}</Badge>}
          </div></td>
          <td><Timestamp value={grant.createdAt} /></td>
          <td>{grant.lastUsedAt ? <Timestamp value={grant.lastUsedAt} /> : c.never}</td>
          <td><Badge tone={status}>{c[status]}</Badge>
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
  const { locale } = useLocale()
  const compact = useMediaQuery('(max-width: 600px)')
  const showActor = audit || rows.some(row => row.actorName || row.actorEmail)
  const items = rows.map(row => {
    const action = <strong title={row.action}>{auditActionLabel(row.action, locale)}</strong>
    const outcome = <Badge tone={row.outcome} title={row.outcome}>{c[row.outcome]}</Badge>
    const actor = row.actorName || row.actorEmail || row.actorType
    const secondary = row.actorEmail ? row.actorName && row.actorEmail : row.actorUserId?.slice(0, 8)
    const time = <Timestamp value={row.createdAt} />
    const resource = <>
      {row.resourceType ? resourceLabel(row.resourceType, locale) : row.resourceId || '—'}
      {row.resourceType && row.resourceId && <small>{row.resourceId}</small>}
      {row.errorCode && <small>{row.errorCode}</small>}
    </>
    const details = audit && <div className="audit-details">{Object.entries(row.details ?? {}).map(([key, value]) =>
      <Badge key={key}>{key} · {String(value)}</Badge>)}</div>
    if (compact) return <li key={row.id}>
      <div className="activity-heading">{action}{outcome}</div>
      <div className="activity-meta"><span>{actor}</span>{time}</div>
      <div className="activity-resource">{row.tool && <code>{row.tool}</code>}{resource}</div>
      {secondary && <small>{secondary}</small>}
      {details}
    </li>
    return <tr key={row.id}>
      <td>{time}</td>
      {showActor && <td><strong>{actor}</strong>{secondary && <small>{secondary}</small>}</td>}
      <td>{action}{row.tool && <small>{row.tool}</small>}</td>
      <td title={row.resourceType}>{resource}</td>
      <td>{outcome}</td>
      {audit && <td>{details}</td>}
    </tr>
  })
  if (compact) return <ul className="activity-list">{items}</ul>
  return <div className="access-scroll"><table className="access-table">
    <thead><tr><th>{c.time}</th>{showActor && <th>{c.actor}</th>}<th>{c.action}</th><th>{c.resource}</th>
      <th>{c.outcome}</th>{audit && <th>{c.details}</th>}</tr></thead>
    <tbody>{items}</tbody>
  </table></div>
}
