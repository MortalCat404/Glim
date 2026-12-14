import {
  ApiErrorSchema, UserDtoSchema, type AcceptInviteRequest, type ConsumePasswordResetRequest,
  type ErrorCode,
} from '@glim/contracts'

export type SignInRequest = Pick<AcceptInviteRequest, 'email' | 'password'>

// Deliberately retain only safe metadata. Neither request bodies nor server text
// should reach error boundaries, query diagnostics or user-facing notifications.
export class ApiClientError extends Error {
  constructor(
    readonly code: ErrorCode | 'NETWORK_ERROR',
    readonly status: number,
    readonly requestId?: string,
  ) {
    super(code)
  }
}

async function request(path: `/auth/${string}`, init: RequestInit) {
  let response: Response
  try {
    response = await fetch('/api/v1' + path, {
      ...init, credentials: 'include', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' },
    })
  } catch {
    throw new ApiClientError('NETWORK_ERROR', 0)
  }
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null)
    const parsed = ApiErrorSchema.safeParse(data)
    if (parsed.success) throw new ApiClientError(parsed.data.code, response.status, parsed.data.requestId)
    throw new ApiClientError(response.status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR', response.status)
  }
  return response
}

async function userRequest(path: '/auth/me' | '/auth/sign-in' | '/auth/accept-invite', init: RequestInit) {
  const response = await request(path, init)
  const result = UserDtoSchema.safeParse(await response.json().catch(() => null))
  if (!result.success) throw new ApiClientError('INTERNAL_ERROR', response.status)
  return result.data
}

async function emptyRequest(path: '/auth/reset-password' | '/auth/sign-out', init: RequestInit) {
  // A misconfigured SPA fallback can return index.html with 200 for an API path.
  const response = await request(path, init)
  if (response.status !== 204) throw new ApiClientError('INTERNAL_ERROR', response.status)
}

function post(body: SignInRequest | ConsumePasswordResetRequest | AcceptInviteRequest): RequestInit {
  return { method: 'POST', body: JSON.stringify(body) }
}

export const authApi = {
  me: (signal: AbortSignal) => userRequest('/auth/me', { signal }),
  signIn: (body: SignInRequest) => userRequest('/auth/sign-in', post(body)),
  acceptInvite: (body: AcceptInviteRequest) => userRequest('/auth/accept-invite', post(body)),
  resetPassword: (body: ConsumePasswordResetRequest) => emptyRequest('/auth/reset-password', post(body)),
  signOut: () => emptyRequest('/auth/sign-out', { method: 'POST' }),
}
