import {
  AcceptInviteRequestSchema, ConsumePasswordResetRequestSchema,
  type AcceptInviteRequest, type ConsumePasswordResetRequest, type ErrorCode,
} from '@glim/contracts'
import type { MessageKey } from '../../i18n/locale.js'
import { ApiClientError, type SignInRequest } from '../../lib/api-client.js'

export type AuthMode = 'login' | 'invite' | 'reset'
export type FieldName = 'email' | 'name' | 'password' | 'confirmPassword'
export type Errors = Partial<Record<FieldName | 'form', MessageKey>>
type Fields = Record<FieldName, string>
type Request =
  | { mode: 'login'; data: SignInRequest }
  | { mode: 'invite'; data: AcceptInviteRequest }
  | { mode: 'reset'; data: ConsumePasswordResetRequest }
type Validation = { ok: true; request: Request } | { ok: false; errors: Errors }

export function validateAuthForm(mode: AuthMode, fields: Fields, token = ''): Validation {
  const { password, confirmPassword } = fields
  const email = fields.email.trim()
  const errors: Errors = {}
  if (mode === 'login') {
    // Track 1A accepts existing nonempty passwords. The minimum is for new ones.
    if (!AcceptInviteRequestSchema.shape.email.safeParse(email).success) errors.email = 'invalid_email'
    if (!password) errors.password = 'required_password'
    if (errors.email || errors.password) return { ok: false, errors }
    return { ok: true, request: { mode, data: { email, password } } }
  }

  if (password !== confirmPassword) errors.confirmPassword = 'password_mismatch'
  function invalid(issues: { path: PropertyKey[] }[]): Validation {
    for (const issue of issues) {
      switch (issue.path[0]) {
        case 'name': errors.name = 'required_name'; break
        case 'email': errors.email = 'invalid_email'; break
        case 'password': errors.password = 'short_password'; break
        case 'token': errors.form = mode === 'invite' ? 'invite_invalid' : 'reset_invalid'; break
        default: errors.form = 'validation_error'
      }
    }
    return { ok: false, errors }
  }
  if (mode === 'invite') {
    const result = AcceptInviteRequestSchema.safeParse({ token, password, email, name: fields.name })
    if (!result.success) return invalid(result.error.issues)
    if (errors.confirmPassword) return { ok: false, errors }
    return { ok: true, request: { mode, data: result.data } }
  }
  const result = ConsumePasswordResetRequestSchema.safeParse({ token, password })
  if (!result.success) return invalid(result.error.issues)
  if (errors.confirmPassword) return { ok: false, errors }
  return { ok: true, request: { mode, data: result.data } }
}

const errorKeys: Partial<Record<ErrorCode | 'NETWORK_ERROR', MessageKey>> = {
  INVALID_CREDENTIALS: 'invalid_credentials',
  ACCOUNT_DISABLED: 'account_disabled',
  RATE_LIMITED: 'rate_limited',
  INVITE_EXPIRED: 'invite_expired',
  INVITE_REVOKED: 'invite_revoked',
  INVITE_ALREADY_USED: 'invite_used',
  INVITE_INVALID: 'invite_invalid',
  PASSWORD_RESET_EXPIRED: 'reset_expired',
  PASSWORD_RESET_USED: 'reset_used',
  PASSWORD_RESET_INVALID: 'reset_invalid',
  CONFLICT: 'conflict',
  VALIDATION_ERROR: 'validation_error',
  NETWORK_ERROR: 'connection_error',
}

export function authErrorKey(error: unknown): MessageKey {
  return (error instanceof ApiClientError && errorKeys[error.code]) || 'request_failed'
}
