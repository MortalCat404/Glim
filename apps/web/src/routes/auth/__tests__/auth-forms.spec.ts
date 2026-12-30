import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PASSWORD_MIN_LENGTH, type ErrorCode } from '@glim/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'
import en from '../../../../messages/en.json' with { type: 'json' }
import zh from '../../../../messages/zh-CN.json' with { type: 'json' }
import { ToastProvider } from '../../../components/ui/Toast.js'
import { LocaleProvider } from '../../../i18n/locale.js'
import { m } from '../../../i18n/paraglide/messages.js'
import { AUTH_ARTWORKS } from '../../../layouts/AuthLayout.js'
import { ApiClientError, authApi } from '../../../lib/api-client.js'
import { ThemeProvider } from '../../../styles/theme.js'
import { AuthPage } from '../AuthPage.js'
import { OAuthConsentPage } from '../OAuthConsentPage.js'
import { isAllowedOAuthRedirect, parseConsentQuery, resolveLoginReturnTarget } from '../oauth-consent.js'
import { authErrorKey, validateAuthForm } from '../validators.js'

const password = 'x'.repeat(10)
const fields = { name: ' Alex ', email: 'alex@example.com', password, confirmPassword: password }

describe('invite-only sign in', () => {
  it('requires a valid email and an existing password, strips unrelated fields', () => {
    expect(validateAuthForm('login', { ...fields, password: '', email: 'alex' })).toEqual({
      ok: false, errors: { email: 'invalid_email', password: 'required_password' },
    })
    expect(validateAuthForm('login', { ...fields, password: 'short' })).toEqual({
      ok: true, request: { mode: 'login', data: { email: fields.email, password: 'short' } },
    })
  })

  it.each(['invite', 'reset'] as const)('checks the password boundary, token and confirmation on %s', mode => {
    expect(PASSWORD_MIN_LENGTH).toBe(10)
    expect(validateAuthForm(mode, fields).ok).toBe(false)
    expect(validateAuthForm(mode, { ...fields, password: password.slice(1) }, 'link')).toMatchObject({
      ok: false, errors: { password: 'short_password', confirmPassword: 'password_mismatch' },
    })
    expect(validateAuthForm(mode, { ...fields, confirmPassword: '' }, 'link')).toEqual({
      ok: false, errors: { confirmPassword: 'password_mismatch' },
    })
    const identity = mode === 'invite' ? { name: 'Alex', email: fields.email } : {}
    expect(validateAuthForm(mode, fields, 'link')).toEqual({
      ok: true, request: { mode, data: { token: 'link', password, ...identity } },
    })
  })

  it('requires a name and invited email', () => {
    expect(validateAuthForm('invite', { ...fields, name: ' ', email: 'bad' }, 'link')).toEqual({
      ok: false, errors: { name: 'required_name', email: 'invalid_email' },
    })
  })

  const cases = [
    ['INVALID_CREDENTIALS', 'invalid_credentials'], ['ACCOUNT_DISABLED', 'account_disabled'],
    ['RATE_LIMITED', 'rate_limited'], ['INVITE_EXPIRED', 'invite_expired'],
    ['INVITE_REVOKED', 'invite_revoked'], ['INVITE_ALREADY_USED', 'invite_used'],
    ['INVITE_INVALID', 'invite_invalid'], ['PASSWORD_RESET_INVALID', 'reset_invalid'],
    ['PASSWORD_RESET_EXPIRED', 'reset_expired'], ['PASSWORD_RESET_USED', 'reset_used'],
    ['INTERNAL_ERROR', 'request_failed'],
  ] satisfies [ErrorCode, keyof typeof en][]
  it.each(cases)('maps %s without retaining server text', async (code, key) => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ code, message: 'untrusted', requestId: 'test' },
      { status: 400 }))
    vi.stubGlobal('fetch', fetcher)
    const error = await authApi.signIn({ email: fields.email, password }).catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(ApiClientError)
    expect(authErrorKey(error)).toBe(key)
    expect(String(error)).not.toContain('untrusted')
    expect(fetcher).toHaveBeenCalledWith('/api/v1/auth/sign-in', expect.objectContaining({
      method: 'POST', credentials: 'include', referrerPolicy: 'no-referrer', cache: 'no-store',
    }))
  })

  it('rejects malformed error envelopes and handles empty 204 responses', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ code: 'INVITE_EXPIRED' }, { status: 400 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 })))
    await expect(authApi.me(new AbortController().signal)).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
    await expect(authApi.resetPassword({ token: 'link', password })).resolves.toBeUndefined()
  })

  it('does not report a successful reset or sign-out for an HTML fallback', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>')))
    await expect(authApi.resetPassword({ token: 'link', password })).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
    await expect(authApi.signOut()).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
  })

  it('ships identical nonempty message keys for both locales', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(m).sort()).toEqual(Object.keys(en).sort())
    expect([...Object.values(zh), ...Object.values(en)].every(value => value.trim())).toBe(true)
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(m[key]({}, { locale: 'en' })).toBe(en[key])
      expect(m[key]({}, { locale: 'zh-CN' })).toBe(zh[key])
    }
  })
})

describe('OAuth 2.1 consent helpers & screen', () => {
  const futureExp = String(Math.floor(Date.now() / 1000) + 300)
  const validChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
  const validQuery = '?' + new URLSearchParams({
    client_id: 'glim-gemini',
    redirect_uri: 'http://127.0.0.1:8765/oauth/callback',
    response_type: 'code',
    scope: 'glim:read glim:cite offline_access',
    resource: 'http://glim.localhost:5173/mcp',
    code_challenge_method: 'S256',
    code_challenge: validChallenge,
    sig: 'signed-hmac-value',
    exp: futureExp,
  }).toString()

  it('validates loopback callbacks, expiry and scopes on consent URLs', () => {
    const ok = parseConsentQuery(validQuery)
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.data.clientId).toBe('glim-gemini')
      expect(ok.data.callbackDisplay).toBe('127.0.0.1:8765/oauth/callback')
      expect(ok.data.scopes).toEqual(['glim:read', 'glim:cite', 'offline_access'])
    }
    expect(parseConsentQuery('')).toEqual({ ok: false, reason: 'invalid' })
    expect(parseConsentQuery(validQuery.replace(futureExp, '100'))).toEqual({ ok: false, reason: 'expired' })
    expect(parseConsentQuery(validQuery.replace('127.0.0.1', 'localhost'))).toEqual({ ok: false, reason: 'invalid' })
    expect(parseConsentQuery(validQuery.replace('http%3A%2F%2F127.0.0.1%3A8765', 'https%3A%2F%2Fevil.example'))).toEqual({
      ok: false, reason: 'invalid',
    })
    expect(parseConsentQuery(validQuery.replace('glim%3Aread+glim%3Acite+offline_access', 'offline_access'))).toEqual({
      ok: false, reason: 'invalid',
    })
  })

  it('prevents open redirects when handing back OAuth codes or resuming login', () => {
    const callback = 'http://127.0.0.1:8765/oauth/callback'
    expect(isAllowedOAuthRedirect(callback + '?code=abc&state=123', callback)).toBe(true)
    expect(isAllowedOAuthRedirect('https://evil.example/oauth/callback?code=abc', callback)).toBe(false)
    expect(isAllowedOAuthRedirect('http://127.0.0.1:9999/oauth/callback?code=abc', callback)).toBe(false)
    expect(isAllowedOAuthRedirect('http://127.0.0.1:8765/other?code=abc', callback)).toBe(false)

    const fromAuthorize = resolveLoginReturnTarget(validQuery)
    expect(fromAuthorize.kind).toBe('redirect')
    if (fromAuthorize.kind === 'redirect') {
      expect(fromAuthorize.url.startsWith('/api/auth/oauth2/authorize?')).toBe(true)
      expect(fromAuthorize.url).not.toContain('sig=')
      expect(fromAuthorize.url).not.toContain('exp=')
    }
    expect(resolveLoginReturnTarget('?next=' + encodeURIComponent('/oauth/consent' + validQuery))).toEqual({
      kind: 'redirect', url: '/oauth/consent' + validQuery,
    })
    for (const url of ['/library?pick=A-1001,A-1002', '/assets/b694f970-5067-484e-aab4-8ba86e7eb9c1']) {
      expect(resolveLoginReturnTarget('?next=' + encodeURIComponent(url))).toEqual({ kind: 'redirect', url })
    }
    for (const url of ['/\\evil', '/%5Cevil', '/%2Fevil', '/login?next=/library', '/invite/token', '/reset-password/token',
      '/q/../login', '/javascript:alert(1)', '/\nevil', '/https://evil.example']) {
      expect(resolveLoginReturnTarget('?next=' + encodeURIComponent(url))).toEqual({ kind: 'default' })
    }
    expect(resolveLoginReturnTarget('?next=https://evil.example/steal')).toEqual({ kind: 'default' })
    expect(resolveLoginReturnTarget('?next=//evil.example/steal')).toEqual({ kind: 'default' })
  })

  it('renders loading and invalid states cleanly in SSR', () => {
    const render = (initialSearch: string) => {
      const router = createRouter({
        routeTree: createRootRoute(),
        history: createMemoryHistory({ initialEntries: ['/oauth/consent' + initialSearch] }),
      })
      const child = createElement(
        ThemeProvider,
        null,
        createElement(LocaleProvider, null, createElement(OAuthConsentPage, { initialSearch })),
      )
      return renderToStaticMarkup(createElement(RouterContextProvider, { router, children: child }))
    }
    const loadingHtml = render(validQuery)
    expect(loadingHtml).toContain('授权外部 Agent 访问拾灵')
    expect(loadingHtml).not.toContain('signed-hmac-value')

    const invalidHtml = render('?invalid=1')
    expect(invalidHtml).toContain('授权请求无效')
    expect(invalidHtml).toContain('class="auth-card"')
    expect(invalidHtml).not.toContain('class="auth-split-card"')
  })
})

describe('editorial split-card AuthPage', () => {
  function renderAuth(mode: 'login' | 'invite' | 'reset', opts: { locale?: 'zh-CN' | 'en'; theme?: 'dark' | 'light' } = {}) {
    const locale = opts.locale ?? 'zh-CN'
    const theme = opts.theme ?? 'dark'
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === 'glim.locale' ? locale : key === 'glim.theme' ? theme : null),
    })
    const queryClient = new QueryClient()
    const router = createRouter({
      routeTree: createRootRoute(),
      history: createMemoryHistory({ initialEntries: [mode === 'login' ? '/login' : `/${mode}/tok`] }),
    })
    const html = renderToStaticMarkup(
      createElement(
        ThemeProvider,
        null,
        createElement(
          LocaleProvider,
          null,
          createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(
              ToastProvider,
              null,
              createElement(RouterContextProvider, {
                router,
                children: createElement(AuthPage, mode === 'login' ? { mode } : { mode, token: 'tok' }),
              }),
            ),
          ),
        ),
      ),
    )
    queryClient.clear()
    return html
  }

  it('renders the split-card layout, themed artwork carousel, vector lockup, and forgot-password hint on login', () => {
    const darkZh = renderAuth('login', { locale: 'zh-CN', theme: 'dark' })
    expect(darkZh).toContain('class="auth-split-card"')
    expect(darkZh).toContain('class="auth-stage-pattern"')
    expect(darkZh).toContain('class="auth-stage-lights"')
    expect(darkZh).toContain('class="auth-brand-lockup"')
    expect(darkZh).toContain('class="auth-brand-en-svg"')
    expect(darkZh).toContain('class="auth-brand-zh-svg"')
    expect(darkZh).toContain('data-auth-art-active="true"')
    expect(darkZh).toContain('01 · 飞白拾灵')
    expect(darkZh).toContain('02 · 暗房灯台')
    expect(darkZh).toContain('欢迎回来')
    expect(darkZh).toContain('忘记密码？')
    expect(darkZh).toContain('仅限团队受邀成员登录')
    // No unimplemented Feishu SSO or OTP code fields
    expect(darkZh).not.toContain('飞书 SSO')
    expect(darkZh).not.toContain('验证码')

    const lightEn = renderAuth('login', { locale: 'en', theme: 'light' })
    expect(lightEn).toContain('data-locale="en"')
    expect(lightEn).toContain('auth-visual-pane is-light')
    expect(lightEn).toContain('01 · Brush &amp; Glim')
    expect(lightEn).toContain('02 · Sunlit Lightbox')
    expect(lightEn).toContain('Welcome Back!')
    expect(lightEn).toContain('Forgot password?')
    expect(AUTH_ARTWORKS.dark).toHaveLength(2)
    expect(AUTH_ARTWORKS.light).toHaveLength(2)
  })

  it('keeps 0-SMTP password activation fields on invite and reset inside the split card', () => {
    const inviteHtml = renderAuth('invite')
    expect(inviteHtml).toContain('class="auth-split-card"')
    expect(inviteHtml).toContain('加入团队空间')
    expect(inviteHtml).toContain('name="name"')
    expect(inviteHtml).toContain('name="email"')
    expect(inviteHtml).toContain('name="password"')
    expect(inviteHtml).toContain('name="confirmPassword"')
    expect(inviteHtml).not.toContain('忘记密码？')

    const resetHtml = renderAuth('reset')
    expect(resetHtml).toContain('class="auth-split-card"')
    expect(resetHtml).toContain('重置密码')
    expect(resetHtml).not.toContain('name="email"')
    expect(resetHtml).toContain('name="password"')
    expect(resetHtml).toContain('name="confirmPassword"')
  })
})
