import { randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { EventEmitter } from 'node:events'
import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encryptApiKey } from '../crypto.js'
import { testAiEngineConnection } from '../settings.js'
import { taggingFixture } from './fixture.js'

vi.mock('node:https', async importOriginal => ({
  ...await importOriginal<typeof import('node:https')>(), request: vi.fn(),
}))
vi.mock('node:dns/promises', async importOriginal => ({
  ...await importOriginal<typeof import('node:dns/promises')>(), lookup: vi.fn(),
}))

const masterKey = randomBytes(32).toString('hex')
const secret = randomBytes(20).toString('hex')
const endpoint = 'https://vision.example.org/v1'
const input = { mode: 'CLOUD_API', model: 'vision', endpoint }
const address = { address: '1.1.1.1', family: 4 }
const provider = vi.mocked(httpsRequest)
const lookupAll: (host: string, options: { all: true }) => Promise<(typeof address)[]> = lookup
const dns = vi.mocked(lookupAll)
function respond(statusCode: number) {
  const destroy = vi.fn()
  const response = { statusCode, headers: { location: 'https://other.example.org' }, destroy,
    body: 'secret upstream body ' + secret } as unknown as IncomingMessage
  provider.mockImplementationOnce((_url, _options, done?: (msg: IncomingMessage) => void) =>
    Object.assign(new EventEmitter(), { end() { done!(response) } }) as unknown as ClientRequest)
  return destroy
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('read-only AI engine connection probe', () => {
  it('pins the validated address and only sends stored credentials to the identical canonical base', async () => {
    const { db, settings, logs, events } = taggingFixture()
    settings.set('AI_ENGINE_ENDPOINT', { value: endpoint })
    settings.set('AI_ENGINE_API_KEY', { value: { endpoint }, secret: encryptApiKey(secret, masterKey, endpoint) })
    dns.mockResolvedValue([address])
    const explicit = randomBytes(16).toString('hex')
    for (const [url, apiKey, expected] of [
      ['https://VISION.example.org:443/api/../v1///', undefined, secret],
      [endpoint, explicit, explicit], [endpoint + '/other', undefined, undefined],
      ['https://other.example.org/v1', undefined, undefined],
    ] as const) {
      const destroy = respond(200)
      const result = await testAiEngineConnection(db, { ...input, endpoint: url, apiKey }, { masterKey })
      expect(result).toEqual({ ok: true, status: 200, latencyMs: expect.any(Number) })
      expect(destroy).toHaveBeenCalledOnce()
      const [target, options] = provider.mock.calls.at(-1)! as [URL, RequestOptions]
      expect(target.href).toBe((url.includes('VISION') ? endpoint : url) + '/models')
      expect(options).toMatchObject({ method: 'GET', agent: false, family: 4 })
      expect(options.headers).toEqual(expected ? { Authorization: 'Bearer ' + expected } : undefined)
      const pinned = vi.fn()
      options.lookup!(target.hostname, {}, pinned)
      expect(pinned).toHaveBeenCalledWith(null, address.address, 4)
    }
    expect(dns).toHaveBeenCalledTimes(4)
    expect(logs).toHaveLength(0)
    expect(events).toHaveLength(0)
    await expect(testAiEngineConnection(db, input, { masterKey: '' })).rejects.toThrow(/^VALIDATION_ERROR$/)
    expect(provider).toHaveBeenCalledTimes(4)
  })

  it('blocks mixed DNS answers for both modes before the socket is opened', async () => {
    const { db } = taggingFixture()
    dns.mockResolvedValue([address, { address: '::1', family: 6 }])
    for (const mode of ['CLOUD_API', 'SELF_HOSTED']) {
      await expect(testAiEngineConnection(db, { ...input, mode, apiKey: secret }, { masterKey }))
        .rejects.toMatchObject({ code: 'SSRF_BLOCKED' })
    }
    expect(provider).not.toHaveBeenCalled()
  })

  it.each([301, 307, 401, 500])('does not follow redirects or echo headers and bodies on %i', async status => {
    const { db } = taggingFixture()
    dns.mockResolvedValue([address])
    const destroy = respond(status)
    const result = await testAiEngineConnection(db, { ...input, apiKey: secret }, { masterKey })
    expect(result).toEqual({ ok: false, status, latencyMs: expect.any(Number), errorCode: 'AI_PROVIDER_ERROR' })
    expect(provider).toHaveBeenCalledOnce()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('bounds DNS and the request with one five-second deadline', async () => {
    const { db } = taggingFixture()
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    const deadline = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(10))
    dns.mockImplementation(() => new Promise(() => {}))
    const result = await testAiEngineConnection(db, { ...input, apiKey: secret }, { masterKey })
    expect(result).toEqual({ ok: false, latencyMs: expect.any(Number), errorCode: 'TIMEOUT' })
    expect(deadline).toHaveBeenCalledWith(5000)
    expect(provider).not.toHaveBeenCalled()
  })
})
