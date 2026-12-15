import { PASSWORD_MIN_LENGTH } from '@glim/contracts'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Field } from '../../components/ui/Field.js'
import { Input } from '../../components/ui/Input.js'
import { useToast } from '../../components/ui/Toast.js'
import { useLocale } from '../../i18n/locale.js'
import { AuthLayout } from '../../layouts/AuthLayout.js'
import { authApi } from '../../lib/api-client.js'
import { resolveLoginReturnTarget } from './oauth-consent.js'
import { authErrorKey, validateAuthForm, type AuthMode, type Errors, type FieldName } from './validators.js'

const submitLabels = { login: 'sign_in', invite: 'accept_invite', reset: 'reset_submit' } as const

export function AuthPage({ mode, token }: { mode: AuthMode; token?: string }) {
  const { t } = useLocale()
  const [errors, setErrors] = useState<Errors>({})
  const [pending, setPending] = useState(false)
  const navigate = useNavigate()
  const client = useQueryClient()
  const notify = useToast()
  const login = mode === 'login'
  const error = (name: FieldName) => errors[name] && t(errors[name])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const data = new FormData(form)
    const value = (name: FieldName) => String(data.get(name) ?? '')
    const result = validateAuthForm(mode, {
      email: value('email'), name: value('name'),
      password: value('password'), confirmPassword: value('confirmPassword'),
    }, token)
    if (!result.ok) {
      setErrors(result.errors)
      const first = form.elements.namedItem(Object.keys(result.errors)[0] ?? '')
      if (first instanceof HTMLInputElement) first.focus()
      return
    }
    setPending(true)
    setErrors({})
    try {
      // One-time secrets stay out of query keys, mutation variables and navigation state.
      const { request } = result
      switch (request.mode) {
        case 'login': await authApi.signIn(request.data); break
        case 'invite': await authApi.acceptInvite(request.data); break
        case 'reset': await authApi.resetPassword(request.data); break
      }
      client.clear()
      if (!form.isConnected) return
      form.reset()
      if (mode === 'reset') notify('reset_complete')
      if (mode === 'login' && typeof window !== 'undefined') {
        const target = resolveLoginReturnTarget(window.location.search)
        if (target.kind === 'redirect') {
          window.location.assign(target.url)
          return
        }
      }
      await navigate({ to: mode === 'reset' ? '/login' : '/discover', replace: true })
    } catch (cause) {
      setErrors({ form: authErrorKey(cause) })
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthLayout>
      <div>
        <h1>{t(`${mode}_title`)}</h1>
        <p className="mt-1 text-secondary">{t(`${mode}_intro`)}</p>
      </div>
      <form className="flex flex-col gap-3" method="post" noValidate aria-busy={pending}
        onSubmit={submit} onInput={() => setErrors({})}>
        {mode === 'invite' && (
          <Field label={t('name')} error={error('name')}>
            <Input name="name" required autoComplete="name" />
          </Field>
        )}
        {mode !== 'reset' && (
          <Field label={t('email')} error={error('email')}>
            <Input name="email" type="email" required autoComplete={login ? 'username' : 'email'}
              placeholder="name@example.com" autoCapitalize="none" spellCheck={false} />
          </Field>
        )}
        <Field label={t(mode === 'reset' ? 'new_password' : 'password')} error={error('password')}>
          <Input name="password" type="password" required autoComplete={login ? 'current-password' : 'new-password'}
            minLength={login ? 1 : PASSWORD_MIN_LENGTH} placeholder={login ? '' : t('password_hint')} />
        </Field>
        {!login && (
          <Field label={t('confirm_password')} error={error('confirmPassword')}>
            <Input name="confirmPassword" type="password" required autoComplete="new-password" />
          </Field>
        )}
        {errors.form && <p className="error" role="alert">{t(errors.form)}</p>}
        <Button type="submit" variant="primary" className="submit" disabled={pending}>
          {t(pending ? 'submitting' : submitLabels[mode])}<ArrowRight />
        </Button>
      </form>
      {login ? (
        <p className="invite-note"><LockKeyhole />{t('invite_only')}</p>
      ) : (
        <Link to="/login" replace className="text-center text-brand-fg">{t('back_to_login')}</Link>
      )}
    </AuthLayout>
  )
}
