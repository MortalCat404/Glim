import { McpScopeSchema, type McpScope } from '@glim/contracts'

export type ConsentScope = McpScope | 'offline_access'
export const CONSENT_SCOPES: readonly ConsentScope[] = [...McpScopeSchema.options, 'offline_access']

const clientIdPattern = /^[A-Za-z0-9._-]{1,128}$/
const loopbackPattern = /^http:\/\/(127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})(\/[^#\\\s]*)$/

export function isLoopbackCallback(value: string): boolean {
  const match = loopbackPattern.exec(value)
  if (!match || Number(match[2]) > 65535 || !URL.canParse(value)) return false
  const url = new URL(value)
  return url.pathname + url.search === match[3]
}

export interface ParsedConsentQuery {
  rawQuery: string
  clientId: string
  redirectUri: string
  callbackDisplay: string
  resource: string | null
  scopes: ConsentScope[]
  expiresAtMs: number
}

export type ConsentQueryResult =
  | { ok: true; data: ParsedConsentQuery }
  | { ok: false; reason: 'invalid' | 'expired' }

export function parseConsentQuery(search: string, nowMs = Date.now()): ConsentQueryResult {
  const rawQuery = search.startsWith('?') ? search.slice(1) : search
  if (!rawQuery) return { ok: false, reason: 'invalid' }
  const params = new URLSearchParams(rawQuery)
  const clientId = params.get('client_id') ?? ''
  const redirectUri = params.get('redirect_uri') ?? ''
  const sig = params.get('sig') ?? ''
  const expRaw = params.get('exp') ?? ''
  const scopeRaw = params.get('scope') ?? ''
  if (!clientIdPattern.test(clientId) || !isLoopbackCallback(redirectUri) || !sig || !/^\d{1,12}$/.test(expRaw)) {
    return { ok: false, reason: 'invalid' }
  }
  const expiresAtMs = Number(expRaw) * 1000
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
    return { ok: false, reason: 'expired' }
  }
  const requested = [...new Set(scopeRaw.split(/\s+/).filter(Boolean))]
  const scopes = requested.filter((item): item is ConsentScope =>
    (CONSENT_SCOPES as readonly string[]).includes(item))
  if (!scopes.some(item => item !== 'offline_access')) {
    return { ok: false, reason: 'invalid' }
  }
  const parsedRedirect = new URL(redirectUri)
  return {
    ok: true,
    data: {
      rawQuery,
      clientId,
      redirectUri,
      callbackDisplay: `${parsedRedirect.host}${parsedRedirect.pathname}`,
      resource: params.get('resource'),
      scopes,
      expiresAtMs,
    },
  }
}

export function isAllowedOAuthRedirect(targetUrl: string, expectedRedirectUri: string): boolean {
  if (!URL.canParse(targetUrl) || !isLoopbackCallback(expectedRedirectUri)) return false
  const target = new URL(targetUrl)
  const expected = new URL(expectedRedirectUri)
  return target.protocol === 'http:'
    && target.hostname === expected.hostname
    && target.port === expected.port
    && target.pathname === expected.pathname
    && !target.username
    && !target.password
}

export type LoginReturnTarget =
  | { kind: 'default' }
  | { kind: 'redirect'; url: string }

/** Preserve local app destinations without accepting network paths or auth loops. */
export function resolveLoginReturnTarget(search: string): LoginReturnTarget {
  const raw = search.startsWith('?') ? search.slice(1) : search
  if (!raw) return { kind: 'default' }
  const params = new URLSearchParams(raw)

  // Case 1: Consent page redirected an unauthenticated user via /login?next=/oauth/consent?...
  const next = params.get('next')
  if (next) {
    if (!next.startsWith('/') || next.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(next)) return { kind: 'default' }
    // OAuth has a signed query including an encoded loopback URI. Keep it byte-for-byte.
    if (next.startsWith('/oauth/consent?')) return { kind: 'redirect', url: next }
    try {
      const decoded = decodeURIComponent(next)
      if (/^\/\/|[\\\x00-\x1f\x7f]|[a-z][a-z0-9+.-]*:/i.test(decoded)) return { kind: 'default' }
      const url = new URL(decoded, 'https://app.invalid')
      if (url.origin !== 'https://app.invalid' || /^\/(?:login|invite|reset-password)(?:\/|$)/i.test(url.pathname)) {
        return { kind: 'default' }
      }
      return { kind: 'redirect', url: next }
    } catch { return { kind: 'default' } }
  }

  // Case 2: Better Auth redirected an unauthenticated /api/auth/oauth2/authorize request to /login?...&sig=...&exp=...
  const clientId = params.get('client_id') ?? ''
  const redirectUri = params.get('redirect_uri') ?? ''
  const responseType = params.get('response_type')
  const method = params.get('code_challenge_method')
  const challenge = params.get('code_challenge') ?? ''
  if (
    params.has('sig') && params.has('exp')
    && clientIdPattern.test(clientId)
    && responseType === 'code'
    && method === 'S256'
    && /^[A-Za-z0-9_-]{43}$/.test(challenge)
    && isLoopbackCallback(redirectUri)
  ) {
    const clean = new URLSearchParams()
    for (const [key, value] of params.entries()) {
      if (key === 'sig' || key === 'exp') continue
      clean.append(key, value)
    }
    return { kind: 'redirect', url: `/api/auth/oauth2/authorize?${clean.toString()}` }
  }

  return { kind: 'default' }
}
