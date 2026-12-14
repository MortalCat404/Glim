import { randomUUID } from 'node:crypto'
import { type ActorContext, TaxonomySnapshotDtoSchema } from '@glim/contracts'
import type { GlimDbOrTx } from '@glim/db'
import { describe, expect, it, vi } from 'vitest'
import { approveTechnique, getTaxonomySnapshot, mergeTechnique, proposeTechnique } from '../index.js'
import { pageBounds, searchTerm } from '../taxonomy-service.js'

describe('controlled taxonomy', () => {
  const member: ActorContext = { type: 'web', userId: 'member', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [] }
  const id = randomUUID()
  const transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({}))
  const db = { transaction } as unknown as GlimDbOrTx

  it('exposes seven stable domain IDs on an empty, read-only database', async () => {
    const builder = { from: () => builder, where: () => builder, orderBy: () => Promise.resolve([]) }
    const empty = { select: () => builder } as unknown as GlimDbOrTx
    const snapshot = TaxonomySnapshotDtoSchema.parse(await getTaxonomySnapshot(empty))
    expect(snapshot.domains).toHaveLength(7)
    expect(snapshot.domains.map(d => d.sortOrder)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect((await getTaxonomySnapshot(empty)).domains).toEqual(snapshot.domains)
  })
  it('rejects invalid transitions and actors before any write', async () => {
    await expect(approveTechnique(db, member, id, 'request')).rejects.toMatchObject({ status: 403 })
    await expect(mergeTechnique(db, member, { sourceId: id, targetId: randomUUID() }, 'request'))
      .rejects.toMatchObject({ status: 403 })
    await expect(proposeTechnique(db, { ...member, status: 'DISABLED' }, { domainId: id, nameZh: '推镜' }, 'request'))
      .rejects.toMatchObject({ status: 403 })
    await expect(mergeTechnique(db, member, { sourceId: id, targetId: id }, 'request')).rejects.toThrow()
    await expect(proposeTechnique(db, member, { domainId: id }, 'request')).rejects.toThrow()
  })
  it('bounds paging and normalizes full-width terms', () => {
    expect(searchTerm('　Ｐｕｓｈ　').term).toBe('push')
    expect(() => searchTerm('x\0y')).toThrow()
    expect(() => pageBounds({ cursor: '1; select' })).toThrow()
    expect(() => pageBounds({ limit: 101 })).toThrow()
    expect(pageBounds({ cursor: '24' })).toEqual({ offset: 24, limit: 24 })
  })
})
