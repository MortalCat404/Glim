import { randomUUID } from 'node:crypto'
import { type ActorContext, TaxonomySnapshotDtoSchema } from '@glim/contracts'
import { auditLogs, domainEvents, users, type GlimDbOrTx } from '@glim/db'
import { describe, expect, it, vi } from 'vitest'
import {
  approveTechnique, getTaxonomySnapshot, listProposedTechniques, mergeTechnique, proposeTechnique, rejectTechnique,
} from '../index.js'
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
    await expect(listProposedTechniques(db, member)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
    await expect(rejectTechnique(db, member, id)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
    await expect(approveTechnique(db, member, id, 'request')).rejects.toMatchObject({ status: 403 })
    await expect(mergeTechnique(db, member, { sourceId: id, targetId: randomUUID() }, 'request'))
      .rejects.toMatchObject({ status: 403 })
    await expect(proposeTechnique(db, { ...member, status: 'DISABLED' }, { domainId: id, nameZh: '推镜' }, 'request'))
      .rejects.toMatchObject({ status: 403 })
    await expect(mergeTechnique(db, member, { sourceId: id, targetId: id }, 'request')).rejects.toThrow()
    await expect(proposeTechnique(db, member, { domainId: id }, 'request')).rejects.toThrow()
  })
  it.each(['CURATOR', 'ADMIN'] as const)('allows %s to review proposals and audits both transitions', async role => {
    const actor = { ...member, role }
    const proposal = {
      id, code: 'T-1', domainId: randomUUID(), nameEn: 'Light', nameZh: '光', aliasesEn: [], aliasesZh: [],
      summaryEn: '', summaryZh: '', implementationGuideEn: '', implementationGuideZh: '', promptSnippetEn: '',
      promptSnippetZh: '', rhythmTags: [], demoAssetId: randomUUID(), status: 'PROPOSED', mergedIntoId: null,
    }
    const logs: unknown[] = []
    const events: unknown[] = []
    const lock = vi.fn(() => [proposal])
    const tx = {
      transaction: (fn: (tx: unknown) => unknown) => fn(tx),
      select: () => ({ from: (table: unknown) => ({ where: () => ({
        for: table === users ? () => [actor] : lock, orderBy: () => [proposal],
      }) }) }),
      update: () => ({ set: (patch: object) => ({ where: () => ({ returning: () => [{ ...proposal, ...patch }] }) }) }),
      insert: (table: unknown) => ({ values: (row: object) => {
        if (table === auditLogs) logs.push(row)
        if (table === domainEvents) events.push(row)
        return { returning: () => [{ ...row, id: randomUUID(), createdAt: new Date() }] }
      } }),
    } as unknown as GlimDbOrTx
    expect(await listProposedTechniques(tx, actor)).toMatchObject({ items: [{ id, status: 'PROPOSED', demoAssetId: null }] })
    expect((await approveTechnique(tx, actor, id, 'approve')).status).toBe('ACTIVE')
    expect((await rejectTechnique(tx, actor, id, 'reject')).status).toBe('DEPRECATED')
    expect(lock).toHaveBeenCalledWith('update')
    expect(logs).toMatchObject(['approve', 'reject'].map(operation => ({
      action: 'TECHNIQUE_PROPOSE', details: { operation }, resourceId: id, actorUserId: actor.userId,
    })))
    expect(events).toEqual(Array(2).fill({ type: 'TAXONOMY_CHANGED', resourceId: id }))
    proposal.status = 'ACTIVE'
    await expect(rejectTechnique(tx, actor, id)).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })
    lock.mockReturnValueOnce([])
    await expect(rejectTechnique(tx, actor, id)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })
    expect(logs).toHaveLength(2)
  })

  it('bounds paging and normalizes full-width terms', () => {
    expect(searchTerm('　Ｐｕｓｈ　').term).toBe('push')
    expect(() => searchTerm('x\0y')).toThrow()
    expect(() => pageBounds({ cursor: '1; select' })).toThrow()
    expect(() => pageBounds({ limit: 101 })).toThrow()
    expect(pageBounds({ cursor: '24' })).toEqual({ offset: 24, limit: 24 })
  })
})
