import { randomUUID } from 'node:crypto'
import type { WebActorContext } from '@glim/contracts'
import { assets, createDb, domains, techniques, users, type GlimTx } from '@glim/db'
import { eq, getTableColumns, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  confirmAnnotation, createAnnotation, createAsset, deleteAnnotation, mergeContribution, rejectAnnotation,
  refreshAssetSearch, updateAnnotation, updateAsset,
} from '../../ingest/index.js'
import { approveTechnique, mergeTechnique } from '../../taxonomy/index.js'
import { getSearchSuggestions, searchAssets } from '../search-service.js'

const actor: WebActorContext = { type: 'web', userId: 'curator', role: 'CURATOR', status: 'ACTIVE', projectSpaceIds: [] }

// Compile real Drizzle statements even when PostgreSQL is unavailable.
function recordingDb(read: (text: string) => unknown[][] = () => []) {
  const calls: { text: string; params: unknown[] }[] = []
  const client = { async query({ text }: { text: string }, params: unknown[]) {
    calls.push({ text, params })
    return { rows: read(text) }
  } }
  return { db: createDb(client as unknown as ReturnType<typeof createDb>['$client']), calls }
}

it('places text rank before quality signals and never counts suggestions', async () => {
  const { db, calls } = recordingDb()
  await getSearchSuggestions(db, actor, { query: 'evening sky', sort: 'relevance' })
  expect(calls.some(c => c.text.includes('count(*)'))).toBe(false)
  const page = calls.find(c => c.text.includes('from "assets"'))!
  expect(page.text).toMatch(/order by case when .*"code" = [\s\S]*"title"[\s\S]*ts_rank_cd[\s\S]*"completeness" desc, .*"citation_count" desc/)
  expect(page.params).toContain('evening | sky')
  expect(page.text).not.toContain('evening')
  for (const query of ['A-1001', '#A-1001']) {
    await searchAssets(db, actor, { query, sort: 'relevance', includeTotal: false })
    expect(calls.at(-1)?.params).toContain('A-1001')
    expect(calls.at(-1)?.params).not.toContain('a | 1001')
  }
})

it('fails the whole taxonomy transition if an annotation writer already holds an asset lock', async () => {
  const id = randomUUID()
  const { db, calls } = recordingDb(text => {
    if (text.includes('from "users"')) return [['CURATOR', 'ACTIVE']]
    if (text.startsWith('update "techniques"')) return [Object.keys(getTableColumns(techniques)).map(key => key === 'id' ? id : null)]
    if (text.includes('for update nowait')) throw Object.assign(new Error('Busy'), { code: '55P03' })
    return []
  })
  await expect(approveTechnique(db, actor, id, 'approve')).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })
  expect(calls.at(-1)?.text).toBe('rollback')
})

it('rebuilds the stored vector from the same bilingual tokens, including active aliases', async () => {
  const id = randomUUID()
  const { db, calls } = recordingDb(text => {
    if (text.includes('from "assets"')) return [[id, 'A-42', '镜头慢慢靠近', 'contrast', ['demo'], ['calm'], 'example.org']]
    if (text.includes('from "annotations"')) return [[id, '推镜', 'Push', ['缓慢推进'], ['Dolly in']]]
    return []
  })
  await db.transaction(tx => refreshAssetSearch(tx, id))
  const phrases = calls.find(c => c.text.includes('from "annotations"'))!
  expect(phrases.text).toContain('"rejected_at" is null')
  expect(phrases.params).toContain('ACTIVE')
  const write = calls.find(c => c.text.includes('update assets'))!
  expect(write.text).toContain("search_tokens = v.tokens, search_vector = to_tsvector('simple', v.tokens)")
  expect(write.params[0]).toBe(id)
  expect(String(write.params[1]).split(' ')).toEqual(expect.arrayContaining([
    'a-42', '头慢', '慢靠', 'contrast', 'demo', 'calm', 'example.org', '推镜', 'push', '缓慢推进', 'dolly',
  ]))
})

describe.skipIf(!process.env.DATABASE_URL)('asset indexing on PostgreSQL 17', () => {
  let db: ReturnType<typeof createDb>
  const push = randomUUID(), zoom = randomUUID(), domainId = randomUUID()
  const base = { motionCode: 'move()', spaceType: 'TEAM_PUBLIC' as const }
  beforeAll(() => { db = createDb() })
  afterAll(async () => { await db?.$client.end() })

  function fixture(run: (tx: GlimTx) => Promise<void>) {
    return db.transaction(async tx => {
      for (const table of ['users', 'spaces', 'space_members', 'assets', 'annotations', 'techniques', 'domains',
        'audit_logs', 'domain_events']) {
        await tx.execute(sql`create temp table ${sql.identifier(table)}
          (like public.${sql.identifier(table)} including all) on commit drop`)
      }
      await tx.insert(users).values({ id: actor.userId, role: actor.role, email: 'test@example.org', name: 'Curator' })
      await tx.insert(domains).values({ id: domainId, slug: 'camera_movement', nameZh: '运镜', nameEn: 'Camera' })
      await tx.insert(techniques).values([
        { id: push, code: 'T-1', domainId, nameZh: '推镜', nameEn: 'Push', aliasesZh: ['缓慢推进'], aliasesEn: ['Dolly in'] },
        { id: zoom, code: 'T-2', domainId, nameZh: '变焦', nameEn: 'Zoom', aliasesZh: ['焦距变化'], aliasesEn: ['Magnify'] },
      ])
      await run(tx)
    })
  }

  // Check the stored vector directly too. Technique joins can hide stale indexes in search results.
  async function indexed(tx: GlimTx, id: string, words: string) {
    const [row] = await tx.select({ hit: sql<boolean>`${assets.searchVector} @@ plainto_tsquery('simple', ${words})`,
      consistent: sql<boolean>`${assets.searchVector} = to_tsvector('simple', ${assets.searchTokens})`,
    }).from(assets).where(eq(assets.id, id))
    expect(row?.consistent).toBe(true)
    return row?.hit
  }

  it('indexes bigrams and active aliases immediately and removes stale aliases on edits, rejection and deletion', () =>
    fixture(async tx => {
      const { asset } = await createAsset(tx, actor, { ...base, title: '镜头慢慢靠近' }, 'create')
      const { id } = asset
      expect(await indexed(tx, id, '头慢 慢靠')).toBe(true)
      expect((await searchAssets(tx, actor, { query: '头慢' })).items.map(a => a.id)).toEqual([id])
      const note = await createAnnotation(tx, actor, id, { techniqueId: push, scopeType: 'WHOLE' }, 'add')
      expect(await indexed(tx, id, '推镜 缓慢推进 dolly')).toBe(true)
      expect((await searchAssets(tx, actor, { query: 'Dolly in', sort: 'relevance' })).items.map(a => a.id)).toEqual([id])
      await updateAsset(tx, actor, id, { title: '夜色', useTags: ['街道倒影'] }, 'edit')
      expect(await indexed(tx, id, '道倒 dolly')).toBe(true)
      expect(await indexed(tx, id, '头慢')).toBe(false)
      await updateAnnotation(tx, actor, id, note.id, { techniqueId: zoom }, 'replace')
      expect(await indexed(tx, id, 'dolly')).toBe(false)
      expect(await indexed(tx, id, 'magnify')).toBe(true)
      await deleteAnnotation(tx, actor, id, note.id, 'delete')
      expect(await indexed(tx, id, 'magnify')).toBe(false)
      await mergeContribution(tx, actor, id, { appendWhySaved: '光线穿透', annotations: [
        { techniqueId: push, scopeType: 'WHOLE' },
      ] }, 'contribute')
      expect(await indexed(tx, id, '线穿 dolly')).toBe(true)

      const { asset: suggested } = await createAsset(tx, actor, { ...base, annotations: [
        { techniqueId: push, scopeType: 'WHOLE' }, { techniqueId: zoom, scopeType: 'WHOLE' },
      ] }, 'suggest')
      expect(await indexed(tx, suggested.id, 'dolly magnify')).toBe(true)
      await rejectAnnotation(tx, actor, suggested.id, suggested.annotations[0]!.id, 'reject')
      expect(await indexed(tx, suggested.id, 'dolly')).toBe(false)
      await confirmAnnotation(tx, actor, suggested.id, suggested.annotations[1]!.id, { techniqueId: push }, 'confirm')
      expect(await indexed(tx, suggested.id, 'dolly')).toBe(true)
      expect(await indexed(tx, suggested.id, 'magnify')).toBe(false)
    }))

  it('ranks exact titles and stronger text ahead of confirmed, highly cited partial matches only in relevance mode', () =>
    fixture(async tx => {
      const { asset: exact } = await createAsset(tx, actor, { ...base, title: 'Evening sky' }, 'exact')
      const { asset: strong } = await createAsset(tx, actor, { ...base, title: 'Evening sky study' }, 'strong')
      const { asset: weak } = await createAsset(tx, actor, { ...base, title: 'Evening', whySaved: 'lighting',
        styleTags: ['warm'] }, 'weak')
      await createAnnotation(tx, actor, weak.id, { techniqueId: push, scopeType: 'WHOLE' }, 'confirm')
      await tx.update(assets).set({ citationCount: 100, isFeatured: true }).where(eq(assets.id, weak.id))
      const query = 'evening sky'
      expect((await searchAssets(tx, actor, { query, sort: 'relevance' })).items.map(a => a.id))
        .toEqual([exact.id, strong.id, weak.id])
      for (const sort of ['featured', 'citations'] as const) {
        expect((await searchAssets(tx, actor, { query, sort })).items[0]?.id).toBe(weak.id)
      }
      expect((await searchAssets(tx, actor, { query: exact.code })).items.map(a => a.id)).toEqual([exact.id])
    }))

  it('refreshes vectors for repointed assets and assets already attached to the merge target', () =>
    fixture(async tx => {
      const ids: string[] = []
      for (const techniqueId of [push, zoom]) {
        const { asset } = await createAsset(tx, actor, { ...base, annotations: [{ techniqueId, scopeType: 'WHOLE' }] }, 'add')
        ids.push(asset.id)
        expect(await indexed(tx, asset.id, 'magnify dolly')).toBe(false)
      }
      await mergeTechnique(tx, actor, { sourceId: push, targetId: zoom }, 'merge')
      for (const id of ids) expect(await indexed(tx, id, 'magnify dolly 变焦 缓慢推进')).toBe(true)
    }))
})
