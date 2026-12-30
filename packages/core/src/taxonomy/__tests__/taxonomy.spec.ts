import { randomUUID } from 'node:crypto'
import { type ActorContext, TaxonomySnapshotDtoSchema } from '@glim/contracts'
import { assets, auditLogs, domainEvents, users, type GlimDbOrTx } from '@glim/db'
import { describe, expect, it, vi } from 'vitest'
import {
  approveTechnique, createTechnique, deprecateTechnique, findSimilarTechniquesInList, getTaxonomySnapshot,
  listProposedTechniques, mergeTechnique, proposeTechnique, rejectTechnique, reopenTechnique, restoreTechnique,
  setTechniqueDemo, updateTechnique,
} from '../index.js'
import { pageBounds, searchTerm } from '../taxonomy-service.js'

describe('controlled taxonomy', () => {
  const member: ActorContext = { type: 'web', userId: 'member', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [] }
  const id = randomUUID()
  const transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({}))
  const db = { transaction } as unknown as GlimDbOrTx

  it('exposes eleven stable domain IDs ordered by canonical display priority on an empty, read-only database', async () => {
    const builder = { from: () => builder, where: () => builder, orderBy: () => Promise.resolve([]) }
    const empty = { select: () => builder } as unknown as GlimDbOrTx
    const snapshot = TaxonomySnapshotDtoSchema.parse(await getTaxonomySnapshot(empty))
    expect(snapshot.domains).toHaveLength(11)
    expect(snapshot.domains.map(d => d.sortOrder)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(snapshot.domains.slice(0, 6).map(d => d.slug)).toEqual([
      'motion', 'web_interaction', 'camera_movement', 'lighting', 'art_style', 'diagram',
    ])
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
        for: table === users ? () => [actor] : lock, orderBy: () => table === assets ? { for: () => [] } : [proposal],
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

  it('scores similar techniques in strict tiers without random character-bag false positives', () => {
    const base = {
      domainId: id, aliasesZh: [], aliasesEn: [], summaryZh: '', summaryEn: '',
      implementationGuideZh: '', implementationGuideEn: '', promptSnippetZh: '', promptSnippetEn: '',
      rhythmTags: [], demoAssetId: null, status: 'ACTIVE' as const, mergedIntoId: null,
    }
    const list = [
      { ...base, id: randomUUID(), code: 'T-1', nameZh: '伦勃朗光', nameEn: 'Rembrandt Lighting', aliasesZh: ['三角光'], aliasesEn: ['Triangle light'] },
      { ...base, id: randomUUID(), code: 'T-2', nameZh: '微阻尼弹簧', nameEn: 'Micro Spring', aliasesZh: ['轻微回弹'], aliasesEn: ['Subtle bounce'] },
      { ...base, id: randomUUID(), code: 'T-3', nameZh: '级联入场', nameEn: 'Stagger Reveal', aliasesZh: ['错峰入场'], aliasesEn: ['Cascade entrance'] },
    ]
    // No random letter-bag collision between Stagger and Rembrandt
    const staggerMatches = findSimilarTechniquesInList(list, { query: 'Stagger' })
    expect(staggerMatches.map(m => m.technique.code)).toEqual(['T-3'])
    expect(staggerMatches[0]?.tier).toBe('HIGH')

    // Exact alias hit -> EXACT tier
    const exactAlias = findSimilarTechniquesInList(list, { query: '三角光' })
    expect(exactAlias[0]).toMatchObject({ tier: 'EXACT', reason: 'EXACT_ALIAS', technique: { code: 'T-1' } })

    // Exact English name hit -> EXACT tier
    const exactName = findSimilarTechniquesInList(list, { query: 'micro spring' })
    expect(exactName[0]).toMatchObject({ tier: 'EXACT', reason: 'EXACT_NAME', technique: { code: 'T-2' } })

    // CJK high similarity hit
    const cjkHigh = findSimilarTechniquesInList(list, { query: '微阻尼弹跳' })
    expect(cjkHigh[0]).toMatchObject({ tier: 'HIGH', technique: { code: 'T-2' } })

    // Unrelated Latin term produces zero hits
    expect(findSimilarTechniquesInList(list, { query: 'Parallax' })).toEqual([])
  })

  it('guards create, update, demo promotion, deprecate, restore, and reopen for members', async () => {
    await expect(createTechnique(db, member, { domainId: id, nameZh: '新技法' }, 'req')).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
    await expect(updateTechnique(db, member, id, { nameZh: '改名' }, 'req')).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
    await expect(setTechniqueDemo(db, member, id, { assetId: randomUUID() }, 'req')).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
    await expect(deprecateTechnique(db, member, id, 'req')).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
    await expect(restoreTechnique(db, member, id, 'req')).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
    await expect(reopenTechnique(db, member, id, 'req')).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
  })
})
