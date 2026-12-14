import { PASSWORD_MIN_LENGTH, type ErrorCode } from '@glim/contracts'
import { describe, expect, it, vi } from 'vitest'
import en from '../../../../messages/en.json' with { type: 'json' }
import zh from '../../../../messages/zh-CN.json' with { type: 'json' }
import { m } from '../../../i18n/paraglide/messages.js'
import { ApiClientError, authApi } from '../../../lib/api-client.js'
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
