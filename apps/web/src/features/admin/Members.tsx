import { UserRoleSchema, type CreateInviteResponse, type CreatePasswordResetResponse, type UserRole } from '@glim/contracts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Link2, MailPlus, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Badge } from '../../components/ui/Badge.js'
import { Button } from '../../components/ui/Button.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { Dialog } from '../../components/ui/Dialog.js'
import { Select } from '../../components/ui/Select.js'
import { Field } from '../../components/ui/Field.js'
import { Input } from '../../components/ui/Input.js'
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
  return <Select name="role" aria-label={label} size={value ? 'sm' : 'form'} disabled={disabled}
    {...(value ? { value } : { defaultValue: 'MEMBER' })}
    onChange={e => change?.(UserRoleSchema.parse(e.target.value))}>
    {UserRoleSchema.options.map(role => <option key={role} value={role}>{t(roles[role])}</option>)}
  </Select>
}

type OneTimeLink = CreateInviteResponse | CreatePasswordResetResponse
export function LinkContent({ link }: { link: OneTimeLink }) {
  const c = useAdminCopy()
  const url = window.location.origin + ('invitePath' in link ? link.invitePath : link.resetPath)
  return <div className="admin-link">
    <div className="admin-link-warn">
      <AlertTriangle aria-hidden="true" />
      <strong>{c.warning}</strong>
    </div>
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
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'demote'; userId: string; role: UserRole }
    | { kind: 'disable'; userId: string; name: string }
  >()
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
        <Field label={t('name') + ' · ' + c.optional}><Input name="name" disabled={busy} /></Field>
        <Field label={t('email') + ' · ' + c.optional}><Input name="email" type="email" disabled={busy} /></Field>
        <Button type="submit" size="form" variant="primary" disabled={busy}>{c.create}</Button>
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
                  if (role === user.role) return
                  if (self) {
                    setConfirmAction({ kind: 'demote', userId: user.id, role })
                    return
                  }
                  void run(() => adminApi.role(user.id, role), 'users')
                }} /></td>
              <td><Badge tone={active ? 'active' : 'revoked'}>{active ? a.active : c.disabled}</Badge></td>
              <td><div className="access-row">
                <Button size="sm" disabled={busy || !active}
                  onClick={() => void run(async () => setLink(await adminApi.reset(user.id)), 'users')}>{c.reset}</Button>
                <Button size="sm" variant={active ? 'danger' : 'secondary'} disabled={busy || self} onClick={() => {
                  if (self) return
                  if (active) {
                    setConfirmAction({ kind: 'disable', userId: user.id, name: user.name })
                    return
                  }
                  void run(async () => {
                    await adminApi.status(user.id, 'enable')
                    await client.invalidateQueries({ queryKey: ['grants'] })
                  }, 'users')
                }}>{active ? c.disable : c.enable}</Button>
              </div></td>
            </tr>
          })}</tbody>
        </table></div>}
    </section>
    <ConfirmDialog
      open={Boolean(confirmAction)}
      tone={confirmAction?.kind === 'disable' ? 'danger' : 'warning'}
      title={confirmAction?.kind === 'disable' ? c.disableTitle(confirmAction.name) : c.demoteTitle}
      description={confirmAction?.kind === 'disable' ? c.confirm : c.demote}
      confirmLabel={confirmAction?.kind === 'disable' ? c.disableConfirm : c.demoteConfirm}
      cancelLabel={c.cancel}
      busy={busy}
      onClose={() => setConfirmAction(undefined)}
      onConfirm={() => {
        const pendingAction = confirmAction
        if (!pendingAction) return
        setConfirmAction(undefined)
        if (pendingAction.kind === 'demote') {
          void run(async () => {
            await adminApi.role(pendingAction.userId, pendingAction.role)
            await client.invalidateQueries({ queryKey: ['session'] })
          }, 'users')
        } else {
          void run(async () => {
            await adminApi.status(pendingAction.userId, 'disable')
            await client.invalidateQueries({ queryKey: ['grants'] })
          }, 'users')
        }
      }}
    />
  </>
}
