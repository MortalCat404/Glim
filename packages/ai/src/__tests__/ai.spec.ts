import { randomBytes, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { request as httpRequest, type ClientRequest } from 'node:http'
import { Readable } from 'node:stream'
import type { WebActorContext } from '@glim/contracts'
import { describe, expect, it, vi } from 'vitest'
import { decryptApiKey, encryptApiKey } from '../crypto.js'
import { assertAssetAiEligible } from '../redline.js'
import { getAiEngineSettings, getAiRuntimeConfig, isPrivateOrReservedIp, updateAiEngineSettings } from '../settings.js'
import { runAssetAiTagging } from '../tagger.js'
import { taggingFixture } from './fixture.js'

vi.mock('node:http', async importOriginal => ({
  ...await importOriginal<typeof import('node:http')>(), request: vi.fn(),
}))

const masterKey = randomBytes(32).toString('hex')
const key = randomBytes(24).toString('hex')
const admin: WebActorContext = { type: 'web', role: 'ADMIN', status: 'ACTIVE', userId: 'admin', projectSpaceIds: [] }
const options = { masterKey, requestId: randomUUID() }
const prepareGrid = async () => Buffer.from('visual')
const note = (techniqueId: string, confidence = 0.9) => ({
  techniqueId, scopeType: 'WHOLE', startMs: null, endMs: null, confidence, note: null,
})

const providerA = 'https://1.1.1.1/v1'
const providerB = 'https://8.8.8.8/v1'
const completion = (suggestions: unknown[] = []) => Response.json({
  id: 'test', object: 'chat.completion', created: 1, model: 'vision',
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant',
    content: JSON.stringify({ suggestions }) } }],
  usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
})

describe('write-only settings', () => {
  it('authenticates the envelope, rejects tampering and wrong or short keys, randomizes the IV', () => {
    const encrypted = encryptApiKey(key, masterKey)
    expect(encrypted).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/)
    expect(decryptApiKey(encrypted, masterKey)).toBe(key)
    expect(encryptApiKey(key, masterKey).split(':')[1]).not.toEqual(encrypted.split(':')[1])
    expect(() => encryptApiKey(key, 'short')).toThrow('Invalid master key length')
    for (const i of [0, 1, 2, 3]) {
      const fields = encrypted.split(':')
      fields[i] = (fields[i]![0] === 'A' ? 'B' : 'A') + fields[i]!.slice(1)
      expect(() => decryptApiKey(fields.join(':'), masterKey)).toThrow(/^Invalid encrypted setting$/)
    }
    expect(() => decryptApiKey(encrypted, key)).toThrow(/^Invalid encrypted setting$/)
  })

  it('authenticates the endpoint as AAD and rejects whitespace-padded short master keys', () => {
    const encrypted = encryptApiKey(key, masterKey, providerA)
    expect(decryptApiKey(encrypted, masterKey, providerA)).toBe(key)
    for (const aad of [providerB, undefined]) {
      expect(() => decryptApiKey(encrypted, masterKey, aad)).toThrow('Invalid encrypted setting')
    }
    const padded = ' '.repeat(32) + 'short'
    expect(() => encryptApiKey(key, padded)).toThrow('Invalid master key length')
    expect(() => decryptApiKey(encrypted, padded, providerA)).toThrow('Invalid master key length')
  })

  it('defaults safely, preserves an omitted secret and clears null without exposing either representation', async () => {
    const { db, settings, logs, events } = taggingFixture()
    settings.clear()
    expect(await getAiEngineSettings(db)).toEqual({ mode: 'DISABLED', hasApiKey: false, endpoint: null,
      model: null, maxFrames: 9, minConfidence: 0.65 })
    const dto = await updateAiEngineSettings(db, admin, {
      mode: 'SELF_HOSTED', endpoint: 'http://localhost:11434/v1', apiKey: key,
    }, options)
    expect(dto.hasApiKey).toBe(true)
    const encrypted = settings.get('AI_ENGINE_API_KEY')!.secret!
    expect(encrypted).not.toContain(key)
    await updateAiEngineSettings(db, admin, { maxFrames: 4 }, options)
    expect(settings.get('AI_ENGINE_API_KEY')?.secret).toBe(encrypted)
    expect((await getAiRuntimeConfig(db, masterKey)).apiKey).toBe(key)
    const visible = JSON.stringify([dto, await getAiEngineSettings(db), logs, events])
    expect(visible).not.toContain(key)
    expect(visible).not.toContain(encrypted)
    expect(logs).toHaveLength(2)
    expect(events[0]?.type).toBe('SETTINGS_CHANGED')
    expect((await updateAiEngineSettings(db, admin, { apiKey: null }, options)).hasApiKey).toBe(false)
    expect((await getAiRuntimeConfig(db, masterKey)).apiKey).toBeNull()
  })

  it.each([false, true])('clears the old credential before dispatch to a new provider (disabled during switch: %s)',
    async disabled => {
      const { db, asset, settings } = taggingFixture()
      await updateAiEngineSettings(db, admin, { mode: 'CLOUD_API', endpoint: providerA, apiKey: key }, options)
      if (disabled) {
        await updateAiEngineSettings(db, admin, { mode: 'DISABLED' }, options)
        expect((await getAiRuntimeConfig(db, '')).apiKey).toBeNull()
      }
      const dto = await updateAiEngineSettings(db, admin, { endpoint: providerB }, options)
      expect(dto.hasApiKey).toBe(false)
      expect(settings.get('AI_ENGINE_API_KEY')).toEqual({ value: null, secret: null })
      if (disabled) await updateAiEngineSettings(db, admin, { mode: 'CLOUD_API' }, options)
      expect(await getAiRuntimeConfig(db, '')).toMatchObject({ hasApiKey: false, apiKey: null })
      const sent = vi.fn()
      await runAssetAiTagging(db, asset.id, 1, {
        masterKey, prepareGrid, cloudPost: async (request, dispatchWithLock) => {
          await dispatchWithLock(async () => { sent(request.url, request.headers.get('authorization')) })
          return completion()
        },
      })
      expect(sent).toHaveBeenCalledExactlyOnceWith(providerB + '/chat/completions', null)
    })

  it('preserves the same envelope on equivalent URLs, model-only and frame-only changes', async () => {
    const { db, settings } = taggingFixture()
    const dto = await updateAiEngineSettings(db, admin, {
      endpoint: 'https://VISION.example.org:443/api/../v1///', apiKey: key,
    }, options)
    const endpoint = 'https://vision.example.org/v1'
    const stored = settings.get('AI_ENGINE_API_KEY')!
    expect(dto.endpoint).toBe(endpoint)
    expect(stored.value).toEqual({ endpoint })
    expect(decryptApiKey(stored.secret!, masterKey, endpoint)).toBe(key)
    for (const patch of [{ model: 'vision2' }, { maxFrames: 3 }, { endpoint }]) {
      expect((await updateAiEngineSettings(db, admin, patch, options)).hasApiKey).toBe(true)
      expect(settings.get('AI_ENGINE_API_KEY')).toBe(stored)
      expect((await getAiRuntimeConfig(db, masterKey)).apiKey).toBe(key)
    }
    expect((await updateAiEngineSettings(db, admin, { endpoint: null }, options)).hasApiKey).toBe(false)
    expect(settings.get('AI_ENGINE_API_KEY')).toEqual({ value: null, secret: null })
  })

  it('never adopts unbound or mismatched credentials and rejects forged binding metadata', async () => {
    const { db, settings } = taggingFixture()
    await updateAiEngineSettings(db, admin, { endpoint: providerB }, options)
    const secret = encryptApiKey(key, masterKey, providerA)
    for (const value of [null, { endpoint: providerA }]) {
      settings.set('AI_ENGINE_API_KEY', { value, secret })
      expect(await getAiRuntimeConfig(db, '')).toMatchObject({ apiKey: null, hasApiKey: false })
      await updateAiEngineSettings(db, admin, { model: 'vision2' }, options)
      expect(settings.get('AI_ENGINE_API_KEY')).toEqual({ value: null, secret: null })
    }
    settings.set('AI_ENGINE_API_KEY', { value: { endpoint: providerB }, secret })
    await expect(getAiRuntimeConfig(db, masterKey)).rejects.toThrow('Invalid encrypted setting')
  })

  it('requires an endpoint and a dedicated master key only when saving or using a credential', async () => {
    const { db, logs, settings } = taggingFixture()
    for (const invalid of ['', ' '.repeat(32), 'x'.repeat(31) + ' ']) {
      await expect(updateAiEngineSettings(db, admin, { apiKey: key }, { ...options, masterKey: invalid }))
        .rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    }
    await expect(updateAiEngineSettings(db, admin, { endpoint: null, apiKey: key }, options))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    expect(logs).toHaveLength(0)
    expect(settings.has('AI_ENGINE_API_KEY')).toBe(false)
    expect(await getAiRuntimeConfig(db, '')).toMatchObject({ mode: 'SELF_HOSTED', apiKey: null })
    await updateAiEngineSettings(db, admin, { apiKey: key }, options)
    await expect(getAiRuntimeConfig(db, '')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    await updateAiEngineSettings(db, admin, { apiKey: null }, { ...options, masterKey: '' })
    expect((await getAiRuntimeConfig(db, '')).apiKey).toBeNull()
  })

  it('locks and rechecks the current admin, including demotion, disablement and deletion', async () => {
    const { db, data, locks, logs, events } = taggingFixture()
    for (const caller of [null, { role: 'ADMIN', status: 'DISABLED' }, { role: 'MEMBER', status: 'ACTIVE' }] as const) {
      data.caller = caller
      await expect(updateAiEngineSettings(db, admin, { apiKey: key }, options)).rejects.toThrow('INSUFFICIENT_ROLE')
    }
    expect(locks).toEqual(['share', 'share', 'share'])
    expect(logs).toHaveLength(0)
    expect(events).toHaveLength(0)
  })

  it('allows public IPv4 and IPv6 cloud addresses over HTTPS only, rejecting private and mapped addresses', async () => {
    const { db } = taggingFixture()
    for (const ip of ['93.184.216.34', '1.1.1.1', '8.8.8.8', '2606:4700:4700::1111']) {
      expect(isPrivateOrReservedIp(ip), ip).toBe(false)
      const host = ip.includes(':') ? '[' + ip + ']' : ip
      await expect(updateAiEngineSettings(db, admin, { mode: 'CLOUD_API', endpoint: 'https://' + host }, options))
        .resolves.toMatchObject({ mode: 'CLOUD_API' })
      await expect(updateAiEngineSettings(db, admin, { endpoint: 'http://' + host }, options))
        .rejects.toMatchObject({ code: 'SSRF_BLOCKED' })
    }
    for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1',
      '::1', '::ffff:127.0.0.1', '::ffff:169.254.169.254', '::ffff:93.184.216.34', 'fc00::1', 'fe80::1',
      '192.0.2.1', '198.51.100.1', '203.0.113.1', '100::1', '2001:db8::1']) {
      expect(isPrivateOrReservedIp(ip), ip).toBe(true)
      const host = ip.includes(':') ? '[' + ip + ']' : ip
      await expect(updateAiEngineSettings(db, admin, { endpoint: 'https://' + host }, options))
        .rejects.toMatchObject({ code: 'SSRF_BLOCKED' })
    }
    expect(isPrivateOrReservedIp('not-an-ip')).toBe(true)
  })

  it('checks roles, malformed URLs, private targets, mapped IPv6 and mode-only updates', async () => {
    const { db } = taggingFixture()
    await expect(updateAiEngineSettings(db, { ...admin, role: 'MEMBER' }, { apiKey: key }, options))
      .rejects.toThrow('INSUFFICIENT_ROLE')
    for (const endpoint of ['file:///tmp', 'https://user@localhost', 'https://localhost/v1?q=2', 'http://localhost/#x']) {
      await expect(updateAiEngineSettings(db, admin, { endpoint }, options)).rejects.toThrow()
    }
    for (const host of ['127.1', '10.0.0.2', '169.254.169.254', '192.168.1.1', '[::1]', '[::ffff:127.0.0.1]', '[fe80::1]']) {
      await updateAiEngineSettings(db, admin, { endpoint: 'http://' + host }, options)
      await expect(updateAiEngineSettings(db, admin, { mode: 'CLOUD_API' }, options)).rejects.toThrow('SSRF_BLOCKED')
    }
  })
})

describe('live AI redline', () => {
  it('applies exact effective-space rules and rejects stale versions', async () => {
    const { db, asset, data } = taggingFixture()
    asset.spaceType = 'PERSONAL_DRAFT'
    expect((await assertAssetAiEligible(db, asset.id)).eligible).toBe(true)
    asset.spaceType = 'PROJECT_SPACE'
    expect((await assertAssetAiEligible(db, asset.id)).eligible).toBe(false)
    data.embargo = new Date(0)
    expect((await assertAssetAiEligible(db, asset.id)).eligible).toBe(true)
    expect((await assertAssetAiEligible(db, asset.id, 2)).eligible).toBe(false)
  })

  it('requires no key, grid or outbound call when disabled or no applicable techniques exist', async () => {
    const { db, asset, settings, mode, catalog } = taggingFixture()
    mode('DISABLED')
    settings.set('AI_ENGINE_API_KEY', { value: null, secret: 'unreadable' })
    const deps = { masterKey: '', prepareGrid: vi.fn(prepareGrid), generateFn: vi.fn(async () => []) }
    expect((await runAssetAiTagging(db, asset.id, 1, deps)).reason).toBe('AI_ENGINE_DISABLED')
    mode('SELF_HOSTED')
    catalog.length = 0
    expect((await runAssetAiTagging(db, asset.id, 1, deps)).written).toBe(0)
    expect(deps.prepareGrid).not.toHaveBeenCalled()
    expect(deps.generateFn).not.toHaveBeenCalled()
  })

  it.each(['confidential', 'archived', 'disabled', 'embargo', 'version'])('aborts before egress after a %s change', async flip => {
    const { db, asset, mode, logs } = taggingFixture()
    const generateFn = vi.fn(async () => [])
    const result = await runAssetAiTagging(db, asset.id, 1, { masterKey, generateFn, prepareGrid: async () => {
      if (flip === 'confidential') asset.licenseType = 'CONFIDENTIAL'
      if (flip === 'archived') asset.status = 'ARCHIVED'
      if (flip === 'disabled') mode('DISABLED')
      if (flip === 'embargo') asset.spaceType = 'PROJECT_SPACE'
      if (flip === 'version') asset.currentVersion++
      return prepareGrid()
    } })
    expect(result.reason).toBeTruthy()
    expect(generateFn).not.toHaveBeenCalled()
    expect(logs[0]).toMatchObject({ outcome: 'DENIED', action: 'AI_INFERENCE' })
  })

  it('locks the asset and discards an in-flight result if confidentiality changes', async () => {
    const { db, asset, notes, catalog, locks, events } = taggingFixture()
    const result = await runAssetAiTagging(db, asset.id, 1, { masterKey, prepareGrid, generateFn: async () => {
      asset.licenseType = 'CONFIDENTIAL'
      return [note(catalog[0]!.id)]
    } })
    expect(result).toEqual({ written: 0, reason: 'CONFIDENTIAL_BLOCKED' })
    expect(locks).toContain('update')
    expect(notes).toHaveLength(0)
    expect(events).toHaveLength(0)
  })

  it('does not use a key cleared while the grid was being produced', async () => {
    const { db, asset } = taggingFixture()
    await updateAiEngineSettings(db, admin, { apiKey: key }, options)
    const generateFn = vi.fn(async () => [])
    const result = await runAssetAiTagging(db, asset.id, 1, {
      masterKey, generateFn, prepareGrid: async () => {
        await updateAiEngineSettings(db, admin, { apiKey: null }, options)
        return prepareGrid()
      },
    })
    expect(result.written).toBe(0)
    expect(generateFn).not.toHaveBeenCalled()
  })

  it('validates active IDs twice, geometry, confidence, confirmed and rejected rows, and batch duplicates', async () => {
    const { db, asset, notes, catalog, events, logs } = taggingFixture()
    const [first, second, third] = catalog.map(t => t.id) as [string, string, string]
    const confirmed = { assetId: asset.id, techniqueId: first, state: 'CONFIRMED' as const }
    notes.push(confirmed, { assetId: asset.id, techniqueId: second, state: 'AI', rejectedAt: new Date() })
    const result = await runAssetAiTagging(db, asset.id, 1, { masterKey, prepareGrid, generateFn: async ({ schema }) => {
      expect(schema.safeParse(note(randomUUID())).success).toBe(false)
      catalog.pop()
      return [note(first), note(third), note(randomUUID()), note(second, 0.64), { ...note(second), endMs: 2 },
        note(second, 0.65), note(second)]
    } })
    expect(result.written).toBe(1)
    expect(notes).toHaveLength(3)
    expect(notes[0]).toEqual(confirmed)
    expect(notes[2]).toMatchObject({ techniqueId: second, state: 'AI', confidence: 0.65 })
    expect(events[0]).toMatchObject({ type: 'ANNOTATIONS_CHANGED', resourceId: asset.id })
    expect(logs[0]).toMatchObject({ action: 'AI_INFERENCE', outcome: 'SUCCESS' })
  })

  it('passes inline WebP and a strict dynamic schema through the installed SDK', async () => {
    const { db, asset, catalog, data } = taggingFixture()
    const suggestion = note(catalog[0]!.id)
    const bytes = Buffer.from(await completion([suggestion]).arrayBuffer())
    const socket = new EventEmitter()
    const end = vi.fn((_body: Buffer) => {
      expect(data.inTransaction).toBe(true)
      socket.emit('finish')
      setImmediate(() => socket.emit('response', Object.assign(Readable.from([bytes]), { statusCode: 200 })))
    })
    vi.mocked(httpRequest).mockReturnValueOnce(Object.assign(socket, { end }) as unknown as ClientRequest)
    expect((await runAssetAiTagging(db, asset.id, 1, { masterKey: '', prepareGrid })).written).toBe(1)
    const body = end.mock.calls[0]![0].toString()
    expect(body).toContain('data:image/webp;base64,')
    expect(body).toContain('json_schema')
    expect(end).toHaveBeenCalledOnce()
    expect(httpRequest).toHaveBeenCalledWith(new URL('http://localhost:11434/v1/chat/completions'),
      expect.objectContaining({ method: 'POST' }))
  })

  it('rechecks at cloud socket dispatch, including a change during provider setup or DNS', async () => {
    const { db, asset, mode, settings, logs, locks, data } = taggingFixture()
    mode('CLOUD_API')
    settings.set('AI_ENGINE_ENDPOINT', { value: 'https://vision.example.org/v1' })
    const send = vi.fn()
    const result = await runAssetAiTagging(db, asset.id, 1, {
      masterKey, prepareGrid, cloudPost: async (_request, dispatchWithLock) => {
        asset.licenseType = 'CONFIDENTIAL'
        await dispatchWithLock(send)
        return completion()
      },
    })
    expect(result.reason).toBe('CONFIDENTIAL_BLOCKED')
    expect(send).not.toHaveBeenCalled()
    expect(locks).toEqual(['share', "select pg_advisory_xact_lock_shared(hashtext('glim.ai.settings'))"])
    expect(data.inTransaction).toBe(false)
    expect(logs[0]?.outcome).toBe('DENIED')
  })

  it('holds both row locks and the settings lock through dispatch, releasing them before inference completes', async () => {
    const { db, asset, mode, settings, data, catalog, notes, locks } = taggingFixture()
    mode('CLOUD_API')
    settings.set('AI_ENGINE_ENDPOINT', { value: providerA })
    asset.spaceId = randomUUID()
    const result = await runAssetAiTagging(db, asset.id, 1, {
      masterKey, prepareGrid, cloudPost: async (_request, dispatchWithLock) => {
        await dispatchWithLock(async () => {
          expect(locks).toEqual(['share', 'share', "select pg_advisory_xact_lock_shared(hashtext('glim.ai.settings'))"])
          expect(data.inTransaction).toBe(true)
          await new Promise(resolve => setImmediate(resolve))
          expect(data.inTransaction).toBe(true)
        })
        expect(data.inTransaction).toBe(false)
        asset.licenseType = 'CONFIDENTIAL'
        return completion([note(catalog[0]!.id)])
      },
    })
    expect(locks).toContain('update')
    expect(result).toEqual({ written: 0, reason: 'CONFIDENTIAL_BLOCKED' })
    expect(notes).toHaveLength(0)
  })

  it('aborts under the dispatch lock if provider settings changed during DNS', async () => {
    const { db, asset } = taggingFixture()
    await updateAiEngineSettings(db, admin, { mode: 'CLOUD_API', endpoint: providerA, apiKey: key }, options)
    const send = vi.fn()
    const result = await runAssetAiTagging(db, asset.id, 1, {
      masterKey, prepareGrid, cloudPost: async (_request, dispatchWithLock) => {
        await updateAiEngineSettings(db, admin, { endpoint: providerB }, options)
        await dispatchWithLock(send)
        return completion()
      },
    })
    expect(result.reason).toBe('ASSET_NOT_ELIGIBLE')
    expect(send).not.toHaveBeenCalled()
  })

  it('aborts a stalled upload and releases the transaction without waiting for the provider deadline', async () => {
    const { db, asset, data, mode, settings } = taggingFixture()
    mode('CLOUD_API')
    settings.set('AI_ENGINE_ENDPOINT', { value: providerA })
    const aborted = vi.fn()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await expect(runAssetAiTagging(db, asset.id, 1, {
        masterKey, prepareGrid, cloudPost: async (_request, dispatchWithLock) => {
          await dispatchWithLock(async signal => {
            signal.addEventListener('abort', aborted)
            vi.advanceTimersByTime(5_000)
            return new Promise(() => {})
          })
          return completion()
        },
      })).rejects.toThrow('AI_PROVIDER_ERROR')
      expect(aborted).toHaveBeenCalledOnce()
      expect(data.inTransaction).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps provider error text out of job failures and audit records', async () => {
    const { db, asset, logs } = taggingFixture()
    await expect(runAssetAiTagging(db, asset.id, 1, {
      masterKey, prepareGrid, generateFn: async () => { throw new Error(key) },
    })).rejects.toThrow(/^AI_PROVIDER_ERROR$/)
    expect(logs[0]).toMatchObject({ outcome: 'FAILED', errorCode: 'AI_PROVIDER_ERROR' })
    expect(JSON.stringify(logs)).not.toContain(key)
  })
})
