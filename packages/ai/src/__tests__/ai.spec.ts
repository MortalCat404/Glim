import { randomBytes, randomUUID } from 'node:crypto'
import type { WebActorContext } from '@glim/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decryptApiKey, encryptApiKey } from '../crypto.js'
import { assertAssetAiEligible } from '../redline.js'
import { getAiEngineSettings, getAiRuntimeConfig, updateAiEngineSettings } from '../settings.js'
import { runAssetAiTagging } from '../tagger.js'
import { taggingFixture } from './fixture.js'

const masterKey = randomBytes(32).toString('hex')
const key = randomBytes(24).toString('hex')
const admin: WebActorContext = { type: 'web', role: 'ADMIN', status: 'ACTIVE', userId: 'admin', projectSpaceIds: [] }
const options = { masterKey, requestId: randomUUID() }
const prepareGrid = async () => Buffer.from('visual')
const note = (techniqueId: string, confidence = 0.9) => ({
  techniqueId, scopeType: 'WHOLE', startMs: null, endMs: null, confidence, note: null,
})

afterEach(() => vi.unstubAllGlobals())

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

  it('defaults safely, preserves an omitted secret and clears null without exposing either representation', async () => {
    const { db, settings, logs, events } = taggingFixture()
    settings.clear()
    expect(await getAiEngineSettings(db)).toEqual({ mode: 'DISABLED', hasApiKey: false, endpoint: null,
      model: null, maxFrames: 9, minConfidence: 0.65 })
    const dto = await updateAiEngineSettings(db, admin, { mode: 'SELF_HOSTED', apiKey: key }, options)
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
    const { db, asset, catalog } = taggingFixture()
    const suggestion = note(catalog[0]!.id)
    const post = vi.fn(async (_request: Request) => Response.json({
      id: 'test', object: 'chat.completion', created: 1, model: 'vision',
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant',
        content: JSON.stringify({ suggestions: [suggestion] }) } }],
      usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
    }))
    vi.stubGlobal('fetch', post)
    expect((await runAssetAiTagging(db, asset.id, 1, { masterKey, prepareGrid })).written).toBe(1)
    const body = await post.mock.calls[0]![0].text()
    expect(body).toContain('data:image/webp;base64,')
    expect(body).toContain('json_schema')
    expect(post).toHaveBeenCalledOnce()
  })

  it('rechecks at cloud socket dispatch, including a change during provider setup or DNS', async () => {
    const { db, asset, mode, settings, logs } = taggingFixture()
    mode('CLOUD_API')
    settings.set('AI_ENGINE_ENDPOINT', { value: 'https://vision.example.org/v1' })
    const send = vi.fn()
    const result = await runAssetAiTagging(db, asset.id, 1, {
      masterKey, prepareGrid, cloudPost: async (_request, beforeSend) => {
        asset.licenseType = 'CONFIDENTIAL'
        await beforeSend()
        return send()
      },
    })
    expect(result.reason).toBe('CONFIDENTIAL_BLOCKED')
    expect(send).not.toHaveBeenCalled()
    expect(logs[0]?.outcome).toBe('DENIED')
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
