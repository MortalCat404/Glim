import { randomUUID } from 'node:crypto'
import type { WebActorContext } from '@glim/contracts'
import { assets, citations, domainEvents, type GlimDb } from '@glim/db'
import { auditService } from '../../audit/index.js'
import { expect, it, vi } from 'vitest'
import { archiveAsset, getAssetDetailOrTombstone, getMyContributions, recordCitation, resolveSharePick, toggleFavorite } from '../index.js'

const actor: WebActorContext = { userId: 'member', role: 'MEMBER', type: 'web', status: 'ACTIVE', projectSpaceIds: [] }
const assetId = randomUUID()

it('rejects agent and inactive actors before reading contributions', async () => {
  const db = { transaction: vi.fn() } as unknown as GlimDb
  await expect(getMyContributions(db, { ...actor, type: 'mcp', grantId: randomUUID(), grantRevoked: false,
    grantExpiresAt: null, scopes: ['glim:read'], allowConfidentialRead: false })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(getMyContributions(db, { ...actor, status: 'DISABLED' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(db.transaction).not.toHaveBeenCalled()
})

it('validates destructive input, citation keys and pick sizes before querying', async () => {
  const db = { transaction: vi.fn(), select: vi.fn() } as unknown as GlimDb
  for (const input of [{ confirm: true, reason: ' ' }, { reason: 'stale' }, { confirm: false, reason: 'stale' }]) {
    await expect(archiveAsset(db, actor, assetId, input, 'request')).rejects.toThrow()
  }
  await expect(recordCitation(db, actor, { assetId, source: 'WEB_COPY' }, 'request')).rejects.toThrow()
  for (const pick of ['', 'A-1,', Array(21).fill('A-1').join(',')]) {
    await expect(resolveSharePick(db, actor, { pick })).rejects.toThrow()
  }
  await expect(toggleFavorite(db, { ...actor, status: 'DISABLED' }, assetId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(db.transaction).not.toHaveBeenCalled()
  expect(db.select).not.toHaveBeenCalled()
})

it('checks citation visibility before disclosing classification or validating provenance', async () => {
  const target = { id: assetId, ownerId: 'another', status: 'ACTIVE', spaceType: 'PERSONAL_DRAFT',
    spaceId: null, licenseType: 'CONFIDENTIAL', embargo: null }
  const query = { from: () => query, leftJoin: () => query, where: () => query, for: () => [target] }
  const db = { transaction: (fn: (tx: unknown) => unknown) => fn({ select: () => query }) } as unknown as GlimDb
  const cite = (source: string) => recordCitation(db, actor, { assetId, source, idempotencyKey: 'x' }, 'request')
  for (const source of ['MCP_AGENT', 'WEB_COPY']) {
    await expect(cite(source)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  }
  target.spaceType = 'TEAM_PUBLIC'
  await expect(cite('WEB_COPY')).rejects.toMatchObject({ code: 'CONFIDENTIAL_BLOCKED' })
  target.licenseType = 'INTERNAL_ORIGINAL'
  await expect(cite('MCP_AGENT')).rejects.toMatchObject({ code: 'FORBIDDEN' })
})

it('restores pick order and exposes no excluded code or reason', async () => {
  const one = { assetId, code: 'A-1' }
  const two = { assetId: randomUUID(), code: 'A-2' }
  const db = { select: () => ({ from: () => ({ where: async () => [one, two] }) }) } as unknown as GlimDb
  expect(await resolveSharePick(db, actor, { pick: 'A-2,A-3,A-1' })).toEqual({ items: [two, one], filteredCount: 1 })
})

it('does not double-count, re-emit or re-audit retries and cannot return a citation for another grant', async () => {
  const grantId = randomUUID()
  const mcp = { ...actor, type: 'mcp' as const, grantId, scopes: ['glim:cite' as const, 'glim:read' as const],
    grantRevoked: false, grantExpiresAt: null, allowConfidentialRead: false }
  const stored = { id: randomUUID(), assetId, source: 'MCP_AGENT', target: null, collectionId: null,
    userId: actor.userId, grantId, idempotencyKey: 'test-key', createdAt: new Date() }
  const target = { ...stored, id: assetId, status: 'ACTIVE', spaceType: 'TEAM_PUBLIC', licenseType: 'COMMERCIAL' }
  const select = { from: () => select, leftJoin: () => select,
    where: () => Object.assign([stored], { for: () => [target] }) }
  const returning = vi.fn().mockReturnValueOnce([stored]).mockReturnValue([])
  const event = vi.fn()
  const update = vi.fn(() => ({ set: () => ({ where: vi.fn() }) }))
  const tx = {
    select: () => select, update,
    insert: (table: unknown) => {
      if (table === domainEvents) return { values: event }
      expect(table).toBe(citations)
      return { values: () => ({ onConflictDoNothing: () => ({ returning }) }) }
    },
  }
  const db = { transaction: (fn: (tx: unknown) => unknown) => fn(tx) } as unknown as GlimDb
  const audit = vi.spyOn(auditService, 'record').mockResolvedValue({} as never)
  const body = { assetId, source: 'MCP_AGENT', idempotencyKey: stored.idempotencyKey }
  try {
    const first = await recordCitation(db, mcp, body, 'one')
    expect(first.grantId).toBe(grantId)
    expect(first).not.toHaveProperty('idempotencyKey')
    expect(await recordCitation(db, mcp, body, 'two')).toEqual(first)
    await expect(recordCitation(db, { ...mcp, grantId: randomUUID() }, body, 'three'))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
    await expect(recordCitation(db, { ...mcp, scopes: ['glim:cite'] }, body, 'no-read'))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(recordCitation(db, { ...mcp, scopes: ['glim:read'] }, body, 'four'))
      .rejects.toMatchObject({ code: 'INSUFFICIENT_SCOPE' })
    expect(update).toHaveBeenCalledExactlyOnceWith(assets)
    expect(event).toHaveBeenCalledExactlyOnceWith({ type: 'CITATION_RECORDED', resourceId: assetId })
    expect(audit).toHaveBeenCalledExactlyOnceWith(tx, expect.objectContaining({ grantId, action: 'CITATION_RECORD' }))
  } finally { audit.mockRestore() }
})

it('never joins annotations for tombstones or invisible drafts', async () => {
  const asset = { id: assetId, ownerId: actor.userId, code: 'A-8', status: 'ARCHIVED', archivedAt: new Date(),
    archiveReason: 'Retired', spaceType: 'PERSONAL_DRAFT', licenseType: 'COMMERCIAL', spaceId: null, title: 'private' }
  const query = { from: () => query, leftJoin: () => query, where: () => query, for: () => [{ asset, embargo: null }] }
  const db = { transaction: (fn: (tx: unknown) => unknown) => fn({ select: () => query }) } as unknown as GlimDb
  expect(await getAssetDetailOrTombstone(db, actor, assetId)).toEqual({ kind: 'tombstone', tombstone: {
    id: assetId, code: asset.code, status: 'ARCHIVED', archiveReason: 'Retired', archivedAt: asset.archivedAt.toISOString(),
  } })
  expect(await getAssetDetailOrTombstone(db, { ...actor, userId: 'other' }, assetId)).toEqual({ kind: 'not_found' })
})
