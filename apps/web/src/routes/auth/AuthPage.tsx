import { PASSWORD_MIN_LENGTH } from '@glim/contracts'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useBrandTransition } from '../../components/transition/BrandTransition.js'
import { useToast } from '../../components/ui/Toast.js'
import { useLocale } from '../../i18n/locale.js'
import { AuthLayout } from '../../layouts/AuthLayout.js'
import { authApi } from '../../lib/api-client.js'
import { resolveLoginReturnTarget } from './oauth-consent.js'
import { authErrorKey, validateAuthForm, type AuthMode, type Errors, type FieldName } from './validators.js'

const submitLabels = { login: 'sign_in', invite: 'accept_invite', reset: 'reset_submit' } as const

function AuthPasswordInput({
  id,
  name,
  autoComplete,
  minLength,
  placeholder,
  disabled,
  invalid,
}: {
  id: string
  name: FieldName
  autoComplete: string
  minLength?: number
  placeholder?: string
  disabled: boolean
  invalid: boolean
}) {
  const { t } = useLocale()
  const [visible, setVisible] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const label = t(visible ? 'hide_password' : 'show_password')

  return (
    <div className="auth-input-box">
      <input
        ref={inputRef}
        id={id}
        name={name}
        className="auth-input has-action"
        type={visible ? 'text' : 'password'}
        required
        autoComplete={autoComplete}
        minLength={minLength}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      />
      <button
        type="button"
        className="auth-input-act"
        disabled={disabled}
        title={label}
        aria-label={label}
        onClick={() => {
          setVisible(value => !value)
          inputRef.current?.focus()
        }}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </button>
    </div>
  )
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function AuthPage({ mode, token }: { mode: AuthMode; token?: string }) {
  const { t } = useLocale()
  const uid = useId()
  const [errors, setErrors] = useState<Errors>({})
  const [pending, setPending] = useState(false)
  const [igniting, setIgniting] = useState(false)
  const [sparkPulse, setSparkPulse] = useState(false)
  const launchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const navigate = useNavigate()
  const client = useQueryClient()
  const notify = useToast()
  const brandTransition = useBrandTransition()
  const login = mode === 'login'
  const error = (name: FieldName) => errors[name] && t(errors[name])

  useEffect(() => () => {
    if (launchTimerRef.current !== null) clearTimeout(launchTimerRef.current)
  }, [])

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
      if (mode === 'reset') {
        notify('reset_complete')
        await navigate({ to: '/login', replace: true })
        return
      }
      if (mode === 'login' && typeof window !== 'undefined') {
        const target = resolveLoginReturnTarget(window.location.search)
        if (target.kind === 'redirect') {
          window.location.assign(target.url)
          return
        }
      }
      const reduced = prefersReducedMotion()
      setIgniting(true)
      if (!reduced) setSparkPulse(true)
      const launch = () => {
        brandTransition.play({
          variant: 'full',
          caption: t(mode === 'invite' ? 'transition_invite' : 'transition_sign_in'),
          onSwap: () => { void navigate({ to: '/discover', replace: true }) },
          onDone: () => notify(mode === 'invite' ? 'transition_invite_done' : 'transition_sign_in_done'),
        })
      }
      if (reduced) {
        launch()
      } else {
        launchTimerRef.current = setTimeout(launch, 120)
      }
    } catch (cause) {
      setIgniting(false)
      setSparkPulse(false)
      setErrors({ form: authErrorKey(cause) })
      setPending(false)
    }
  }

  const nameId = `${uid}-name`
  const emailId = `${uid}-email`
  const passwordId = `${uid}-password`
  const confirmId = `${uid}-confirm`

  const footer = login ? (
    t('invite_only')
  ) : mode === 'invite' ? (
    <>
      {t('auth_have_account')}
      <Link to="/login" replace className="auth-foot-link">{t('back_to_login')}</Link>
    </>
  ) : (
    <Link to="/login" replace className="auth-foot-link">{t('back_to_login')}</Link>
  )

  return (
    <AuthLayout variant="split" igniting={igniting} sparkPulse={sparkPulse} footer={footer}>
      <div className="auth-head">
        <div>
          <h1 className="auth-title">{t(`${mode}_title`)}</h1>
          <p className="auth-sub">{t(`${mode}_intro`)}</p>
        </div>
      </div>

      <form
        className="auth-form-body"
        method="post"
        noValidate
        aria-busy={pending}
        onSubmit={submit}
        onInput={() => setErrors({})}
      >
        {mode === 'invite' && (
          <div className="auth-field">
            <div className="auth-field-top"><label htmlFor={nameId}>{t('name')}</label></div>
            <input
              id={nameId}
              name="name"
              className="auth-input"
              type="text"
              required
              autoComplete="name"
              placeholder={t('name_placeholder')}
              disabled={pending}
              aria-invalid={Boolean(errors.name) || undefined}
            />
            {error('name') && <p className="auth-field-error" role="alert">{error('name')}</p>}
          </div>
        )}

        {mode !== 'reset' && (
          <div className="auth-field">
            <div className="auth-field-top"><label htmlFor={emailId}>{t('email')}</label></div>
            <input
              id={emailId}
              name="email"
              className="auth-input"
              type="email"
              required
              autoComplete={login ? 'username' : 'email'}
              placeholder={t('email_placeholder')}
              autoCapitalize="none"
              spellCheck={false}
              disabled={pending}
              aria-invalid={Boolean(errors.email) || undefined}
            />
            {error('email') && <p className="auth-field-error" role="alert">{error('email')}</p>}
          </div>
        )}

        <div className="auth-field">
          <div className="auth-field-top">
            <label htmlFor={passwordId}>{t(mode === 'reset' ? 'new_password' : 'password')}</label>
          </div>
          <AuthPasswordInput
            id={passwordId}
            name="password"
            autoComplete={login ? 'current-password' : 'new-password'}
            minLength={login ? 1 : PASSWORD_MIN_LENGTH}
            placeholder={login ? t('password_placeholder') : t('password_hint')}
            disabled={pending}
            invalid={Boolean(errors.password)}
          />
          {error('password') && <p className="auth-field-error" role="alert">{error('password')}</p>}
        </div>

        {!login && (
          <div className="auth-field">
            <div className="auth-field-top"><label htmlFor={confirmId}>{t('confirm_password')}</label></div>
            <AuthPasswordInput
              id={confirmId}
              name="confirmPassword"
              autoComplete="new-password"
              disabled={pending}
              invalid={Boolean(errors.confirmPassword)}
            />
            {error('confirmPassword') && <p className="auth-field-error" role="alert">{error('confirmPassword')}</p>}
          </div>
        )}

        {login && (
          <div className="auth-options-row">
            <button
              type="button"
              className="auth-forgot-btn"
              onClick={() => notify('forgot_password_hint')}
            >
              {t('forgot_password')}
            </button>
          </div>
        )}

        {errors.form && <p className="error" role="alert">{t(errors.form)}</p>}

        <div className="auth-actions">
          <button type="submit" className="auth-submit-btn" disabled={pending}>
            <span>{t(pending ? 'submitting' : submitLabels[mode])}</span>
          </button>
        </div>
      </form>
    </AuthLayout>
  )
}
