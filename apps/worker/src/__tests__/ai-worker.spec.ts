import { createHash, randomUUID } from 'node:crypto'
import { AI_TAG_QUEUE, createMediaQueues, derivativeKey, PROC_VERSION, type StorageDriver } from '@glim/storage'
import type { PgBoss } from 'pg-boss'
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
import { annotations, assets, assetVersions, auditLogs, systemSettings, techniques, type GlimTx } from '@glim/db'
import type { EligibleAsset } from '@glim/ai'
import { buildVlmGrid, enqueueReadyAsset, handleAiTagJob } from '../ai.js'

function fixture() {
  const asset: EligibleAsset = {
    id: randomUUID(), ownerId: 'owner', spaceType: 'TEAM_PUBLIC', spaceId: null, status: 'ACTIVE',
    licenseType: 'COMMERCIAL', mediaType: 'IMAGE', currentVersion: 1, durationMs: null, motionKind: null,
  }
  const catalog = [{ id: randomUUID(), nameZh: '渐变', nameEn: 'Gradient', aliasesZh: [], aliasesEn: ['Ramp'] }]
  const versions: Partial<typeof assetVersions.$inferSelect>[] = []
  const notes: unknown[] = []
  let engine = 'SELF_HOSTED'
  const db = {
    execute: vi.fn(),
    transaction: (fn: (tx: GlimTx) => unknown) => fn(db),
    selectDistinct: () => db.select(),
    select: (fields?: { code?: unknown }) => ({
      from(table: unknown) {
        const rows = new Map<unknown, unknown[]>([
          [assets, fields?.code ? [{ id: asset.id, code: 'A-0001' }] : [{ asset: { ...asset }, mode: engine }]],
          [techniques, catalog], [assetVersions, versions],
          [annotations, notes.map(() => ({ assetId: asset.id, techniqueId: catalog[0]!.id, ...catalog[0] }))],
          [systemSettings, [{ key: 'AI_ENGINE_MODE', value: engine }]],
        ])
        return {
          leftJoin() { return this }, innerJoin() { return this }, where() { return this }, orderBy() { return this },
          for() { return rows.get(table) ?? [] },
          then(resolve: (result: unknown[]) => void) { resolve(rows.get(table) ?? []) },
        }
      },
    }),
    insert: (table: unknown) => ({
      values(value: object) {
        if (table === annotations && Array.isArray(value)) notes.push(...value)
        if (table === auditLogs) return { returning: () => [{ ...value, id: randomUUID(), createdAt: new Date() }] }
      },
    }),
  } as unknown as GlimTx
  const state = { asset, db, versions, notes, catalog, mode: (value: string) => { engine = value } }
  const payload = { assetId: state.asset.id, version: 1 }
  const send = vi.fn(async () => 'job')
  const boss = { send } as unknown as PgBoss
  const readBytes = vi.fn(async () => Buffer.alloc(0))
  const storage = { readBytes } as unknown as StorageDriver
  const generateFn = vi.fn(async () => [{
    techniqueId: state.catalog[0]!.id, scopeType: 'WHOLE', confidence: 1, startMs: null, endMs: null, note: null,
  }])
  const handle = () => handleAiTagJob({ db: state.db, storage, masterKey: '', generateFn }, payload)
  return { ...state, payload, send, boss, readBytes, generateFn, handle }
}

describe('AI worker', () => {
  it('creates an exclusive queue and schedules a deterministic singleton in the publication transaction', async () => {
    const { db, payload, send, boss } = fixture()
    const createQueue = vi.fn(async () => undefined)
    await createMediaQueues({ createQueue })
    expect(createQueue).toHaveBeenCalledWith(AI_TAG_QUEUE, { policy: 'exclusive' })
    await enqueueReadyAsset(db, payload, boss)
    expect(send).toHaveBeenCalledWith('ai-tag', payload, expect.objectContaining({
      singletonKey: `${payload.assetId}:1:ai-tag:${PROC_VERSION}`, db: { executeSql: expect.any(Function) },
    }))
  })

  it.each(['AI_ENGINE_DISABLED', 'CONFIDENTIAL_BLOCKED', 'ASSET_NOT_ELIGIBLE'])(
    'checkpoints 1 and 2 prevent enqueue and reads on %s', async reason => {
      const { asset, mode, db, boss, payload, send, readBytes, handle, generateFn } = fixture()
      if (reason === 'AI_ENGINE_DISABLED') mode('DISABLED')
      if (reason === 'CONFIDENTIAL_BLOCKED') asset.licenseType = 'CONFIDENTIAL'
      if (reason === 'ASSET_NOT_ELIGIBLE') asset.currentVersion++
      expect(await enqueueReadyAsset(db, payload, boss)).toBeNull()
      expect(send).not.toHaveBeenCalled()
      expect(await handle()).toEqual({ written: 0, reason })
      expect(readBytes).not.toHaveBeenCalled()
      expect(generateFn).not.toHaveBeenCalled()
    })

  it.each([3, 4, 0])('uses verified derivatives, enforcing confidentiality at checkpoint %i (0 means success)', async flip => {
    const { asset, versions, notes, generateFn, readBytes, handle } = fixture()
    const bytes = await sharp({ create: { width: 128, height: 72, channels: 3, background: 'tomato' } }).webp().toBuffer()
    versions.push({ derivativesManifest: { poster: {
      storageKey: derivativeKey(asset.id, 1, 'poster'), sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    } } })
    readBytes.mockImplementation(async () => {
      if (flip === 3) asset.licenseType = 'CONFIDENTIAL'
      return bytes
    })
    const generate = generateFn.getMockImplementation()!
    generateFn.mockImplementation(async () => {
      if (flip === 4) asset.licenseType = 'CONFIDENTIAL'
      return generate()
    })
    expect((await handle()).reason).toBe(flip ? 'CONFIDENTIAL_BLOCKED' : null)
    expect(generateFn).toHaveBeenCalledTimes(flip === 3 ? 0 : 1)
    expect(notes).toHaveLength(flip ? 0 : 1)
  })

  it('samples a 5x4 filmstrip down to the configured frame budget, capped at nine', async () => {
    const bytes = await sharp({ create: { width: 960, height: 432, channels: 3, background: 'blue' } }).webp().toBuffer()
    for (const [budget, width, height] of [[1, 192, 108], [2, 384, 108], [9, 576, 324], [20, 576, 324]] as const) {
      const result = await buildVlmGrid(bytes, true, budget)
      expect(await sharp(result).metadata()).toMatchObject({ format: 'webp', width, height })
    }
  })
})
