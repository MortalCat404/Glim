import { UserRoleSchema, type CreateInviteResponse, type CreatePasswordResetResponse, type UserRole } from '@glim/contracts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link2, MailPlus, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { useLocale } from '../../i18n/locale.js'
import { CopyButton, QueryState, Timestamp } from '../agents/Access.js'
import { useAgentCopy } from '../agents/copy.js'
import { adminApi } from './api.js'
import { useAdminCopy } from './copy.js'

const roles = { MEMBER: 'member', CURATOR: 'curator', ADMIN: 'administrator' } as const

function RoleSelect({ value, change, disabled, label }: {
  value?: UserRole; change?: (role: UserRole) => void; disabled: boolean; label: string
}) {
  const { t } = useLocale()
  return <select name="role" aria-label={label} className="input" disabled={disabled}
    {...(value ? { value } : { defaultValue: 'MEMBER' })}
    onChange={e => change?.(UserRoleSchema.parse(e.target.value))}>
    {UserRoleSchema.options.map(role => <option key={role} value={role}>{t(roles[role])}</option>)}
  </select>
}

type OneTimeLink = CreateInviteResponse | CreatePasswordResetResponse
export function LinkContent({ link }: { link: OneTimeLink }) {
  const c = useAdminCopy()
  const url = window.location.origin + ('invitePath' in link ? link.invitePath : link.resetPath)
  return <div className="admin-link">
    <strong>{c.warning}</strong>
    <code>{url}</code>
    <div className="access-row"><span>{c.expires} · <Timestamp value={link.expiresAt} /></span>
      <CopyButton label={'invitePath' in link ? c.inviteUrl : c.resetUrl} value={url} /></div>
  </div>
}

export function Members({ currentUserId }: { currentUserId: string }) {
  const { t } = useLocale()
  const c = useAdminCopy()
  const a = useAgentCopy()
  const client = useQueryClient()
  const users = useQuery({
    queryKey: ['admin', 'users'], queryFn: ({ signal }) => adminApi.users(signal), retry: false, gcTime: 0,
  })
  const invites = useQuery({
    queryKey: ['admin', 'invites'], queryFn: ({ signal }) => adminApi.invites(signal), retry: false, gcTime: 0,
  })
  const [link, setLink] = useState<OneTimeLink>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const pending = invites.data?.filter(row => !row.revokedAt && !row.usedAt && Date.parse(row.expiresAt) > Date.now())

  // Keep single-use URLs in this mounted dialog only, outside the query and mutation caches.
  async function run(action: () => Promise<unknown>, list: 'users' | 'invites') {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await action()
      await client.invalidateQueries({ queryKey: ['admin', list] })
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const name = String(data.get('name')).trim()
    const email = String(data.get('email')).trim()
    void run(async () => {
      setLink(await adminApi.invite({ role: UserRoleSchema.parse(data.get('role')), ...(name && { name }), ...(email && { email }) }))
      form.reset()
    }, 'invites')
  }
  return <>
    <section className="access-card">
      <h2><MailPlus />{c.invite}</h2>
      <form className="admin-form" onSubmit={invite}>
        <label className="field">{c.role}<RoleSelect disabled={busy} label={c.role} /></label>
        <label className="field">{t('name')} · {c.optional}<input className="input" name="name" disabled={busy} /></label>
        <label className="field">{t('email')} · {c.optional}<input className="input" name="email" type="email" disabled={busy} /></label>
        <Button type="submit" variant="primary" disabled={busy}>{c.create}</Button>
      </form>
      <p className="access-muted">{c.noMail}</p>
    </section>
    {link && <Dialog open onClose={() => setLink(undefined)} title={'invitePath' in link ? c.inviteUrl : c.resetUrl}>
      <LinkContent link={link} />
    </Dialog>}
    {failed && <p role="alert" className="error">{t('request_failed')}</p>}
    <section className="access-card">
      <h2><Link2 />{c.pending}</h2>
      {!pending?.length || invites.isError ? <QueryState query={invites} /> :
        <div className="access-scroll"><table className="access-table">
          <thead><tr><th>{c.recipient}</th><th>{c.role}</th><th>{c.expires}</th><th>{a.action}</th></tr></thead>
          <tbody>{pending.map(row => <tr key={row.id}>
            <td>{row.name || row.email || c.any}{row.name && <small>{row.email}</small>}</td>
            <td>{t(roles[row.role])}</td><td><Timestamp value={row.expiresAt} /></td>
            <td><Button size="sm" disabled={busy} onClick={() => void run(() => adminApi.revoke(row.id), 'invites')}>
              {a.revoke}</Button></td>
          </tr>)}</tbody>
        </table></div>}
    </section>
    <section className="access-card">
      <h2><Users />{c.team}</h2>
      {!users.data?.length || users.isError ? <QueryState query={users} /> :
        <div className="access-scroll"><table className="access-table">
          <thead><tr><th>{a.member}</th><th>{c.role}</th><th>{a.status}</th><th>{a.action}</th></tr></thead>
          <tbody>{users.data.map(user => {
            const self = currentUserId === user.id
            const active = user.status === 'ACTIVE'
            return <tr key={user.id}>
              <td><strong>{user.name}</strong>{self && ' · ' + c.you}<small>{user.email}</small></td>
              <td><RoleSelect label={c.role + ' · ' + user.name} disabled={busy} value={user.role}
                change={role => {
                  if (self && !window.confirm(c.demote)) return
                  void run(async () => {
                    await adminApi.role(user.id, role)
                    if (self) await client.invalidateQueries({ queryKey: ['session'] })
                  }, 'users')
                }} /></td>
              <td><span className="access-badge" data-tone={active ? 'active' : 'revoked'}>{active ? a.active : c.disabled}</span></td>
              <td><div className="access-row">
                <Button size="sm" disabled={busy || !active}
                  onClick={() => void run(async () => setLink(await adminApi.reset(user.id)), 'users')}>{c.reset}</Button>
                <Button size="sm" variant={active ? 'danger' : 'secondary'} disabled={busy || self} onClick={() => {
                  if (self || (active && !window.confirm(c.confirm + ' ' + user.name + '?'))) return
                  void run(async () => {
                    await adminApi.status(user.id, active ? 'disable' : 'enable')
                    await client.invalidateQueries({ queryKey: ['grants'] })
                  }, 'users')
                }}>{active ? c.disable : c.enable}</Button>
              </div></td>
            </tr>
          })}</tbody>
        </table></div>}
    </section>
  </>
}
