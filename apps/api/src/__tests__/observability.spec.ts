import type { GlimDb } from '@glim/db'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../app.js'
import { createApiLogger, sanitizeLogText, summarizeError } from '../logger.js'

function mockDb(executeImpl: () => Promise<unknown> = async () => [{ '?column?': 1 }]) {
  return { execute: vi.fn(executeImpl) } as unknown as GlimDb
}

const config = {
  appOrigin: 'https://glim.example.com',
  authSecret: 'a'.repeat(32),
}

describe('API structured sanitized logging and readiness', () => {
  it('redacts tokens, credentials, private keys, invite/reset URLs, and signed queries', () => {
    const raw = [
      'Failed at https://user:pass@storage.example.org/obj?X-Amz-Signature=secret123#frag',
      'db=postgresql://glim:topsecret@postgres:5432/glim?sslkey=bad',
      'link=https://glim.example.com/invite/raw-invite-token-999',
      'path=/reset-password/raw-reset-token-888',
      'Authorization: Bearer opaque-secret-token',
      'Cookie: better-auth.session_token=session-secret',
      'password="my-password" api_key=example-api-val',
      ['-----BEGIN ', 'PRIVATE KEY-----\nexample-key\n-----END ', 'PRIVATE KEY-----'].join(''),
    ].join(' | ')
    const safe = sanitizeLogText(raw)
    expect(safe).toContain('https://storage.example.org/obj')
    expect(safe).toContain('postgresql://postgres:5432/glim')
    expect(safe).toContain('https://glim.example.com/invite/[REDACTED]')
    expect(safe).toContain('/reset-password/[REDACTED]')
    expect(safe).not.toMatch(/topsecret|raw-invite-token|raw-reset-token|opaque-secret|session-secret|my-password|example-api-val|X-Amz-Signature|example-key|pass@/i)
  })

  it('serves GET /healthz with 200 when PG responds and 503 + sanitized error log on failure', async () => {
    const lines: string[] = []
    const logger = createApiLogger(line => lines.push(line))
    const healthyApp = createApp({ db: mockDb(), config, logger })
    const okRes = await healthyApp.request('/healthz')
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get('cache-control')).toBe('no-store')
    expect(await okRes.json()).toEqual({ ok: true })
    expect(lines).toHaveLength(0)

    const failingDb = mockDb(async () => {
      throw new Error('connect ECONNREFUSED postgresql://glim:supersecret@postgres:5432/glim')
    })
    const unhealthyApp = createApp({ db: failingDb, config, logger })
    const failRes = await unhealthyApp.request('/healthz')
    expect(failRes.status).toBe(503)
    expect(await failRes.json()).toEqual({ ok: false })
    expect(lines).toHaveLength(1)
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>
    expect(parsed).toMatchObject({ level: 'error', service: 'api', event: 'api.healthz_failed' })
    expect(lines[0]).not.toContain('supersecret')
    expect(lines[0]).toContain('postgresql://postgres:5432/glim')
  })

  it('logs unhandled 500 errors with requestId and redacts sensitive fields while staying silent on 4xx', async () => {
    const lines: string[] = []
    const logger = createApiLogger(line => lines.push(line))
    const app = createApp({
      db: mockDb(),
      config,
      logger,
      registerRoutes(hono) {
        hono.get('/boom/invite/secret-link-token', () => {
          throw new Error('upstream failed with Bearer secret-bearer-xyz')
        })
      },
    })

    const res = await app.request('/boom/invite/secret-link-token', {
      headers: { 'X-Request-Id': 'req-500-check' },
    })
    expect(res.status).toBe(500)
    expect(await res.json()).toMatchObject({ code: 'INTERNAL_ERROR', requestId: 'req-500-check' })
    expect(lines).toHaveLength(1)
    const entry = JSON.parse(lines[0]!) as Record<string, unknown>
    expect(entry).toMatchObject({
      level: 'error',
      service: 'api',
      event: 'api.unhandled_error',
      requestId: 'req-500-check',
      method: 'GET',
      path: '/boom/invite/[REDACTED]',
      status: 500,
    })
    expect(lines[0]).not.toContain('secret-link-token')
    expect(lines[0]).not.toContain('secret-bearer-xyz')

    const summary = summarizeError(Object.assign(new Error('bad token=abc'), { code: 'EIO' }))
    expect(summary).toEqual({ errorName: 'Error', errorCode: 'EIO', errorMessage: 'bad [REDACTED]' })
  })
})
