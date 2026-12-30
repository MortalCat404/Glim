import { randomUUID } from 'node:crypto'
import { assets, auditLogs, domainEvents, users, type GlimDb, type GlimTx } from '@glim/db'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { snapRange, snapToShot } from '../../../../../apps/web/src/features/inbox/snapping.js'
import {
  computeCompleteness, createAsset, extractBasicSearchTokens, findVisibleDuplicates, inferDefaultLicense,
  nextAssetCode, normalizeSourceUrl, updateAsset,
} from '../index.js'

describe('capture metadata', () => {
  it('scores once per signal, ignoring blanks, suggestions and rejections', () => {
    expect(computeCompleteness({ title: ' ', styleTags: [' '], processState: 'FAILED' }, [
      { state: 'AI' }, { state: 'CONFIRMED', rejectedAt: new Date() },
    ])).toBe(0)
    expect(computeCompleteness({ title: 'Key light', whySaved: 'shape' }, [])).toBe(45)
    expect(computeCompleteness({ motionIdea: {}, useTags: ['intro'] }, [])).toBe(25)
    expect(computeCompleteness({ motionCode: 'a' }, [{ state: 'AI' }])).toBe(10)
    expect(computeCompleteness({ title: 'A', whySaved: 'B', useTags: ['C'], styleTags: ['D'], processState: 'READY' },
      [{ state: 'CONFIRMED' }, { state: 'CONFIRMED' }])).toBe(100)
  })

  it('gives project confidentiality priority over external attribution', () => {
    expect(inferDefaultLicense({})).toBe('INTERNAL_ORIGINAL')
    expect(inferDefaultLicense({ sourceUrl: 'https://example.org' })).toBe('EXTERNAL_INSPIRATION')
    expect(inferDefaultLicense({ spaceType: 'PROJECT_SPACE', sourceUrl: 'https://example.org' })).toBe('CONFIDENTIAL')
  })

  it('segments mixed language metadata without punctuation or repeated whitespace', () => {
    const tokens = extractBasicSearchTokens({ title: '镜头  光线   Soft', whySaved: '  LIGHT!', useTags: ['slow'],
      styleTags: ['soft'], sourceDomain: 'EXAMPLE.org' })
    expect(tokens.split(' ')).toEqual(['镜头', '光线', 'soft', 'light', 'slow', 'example', 'org', 'example.org'])
    expect(extractBasicSearchTokens({ code: 'A-42', title: '镜头慢慢靠近' }, ['推镜头', 'Dolly in']).split(' '))
      .toEqual(expect.arrayContaining(['a-42', '头慢', '慢靠', '推镜头', 'dolly', 'in']))
    expect(extractBasicSearchTokens({})).toBe('')
  })

  it('canonicalizes URL comparisons while retaining meaningful parameters and case-sensitive paths', () => {
    expect(normalizeSourceUrl('HTTPS://EXAMPLE.org:443/A/?UTM_source=a&x=2&fbclid=k&gclid=z&b=3#top'))
      .toBe('https://example.org/A?b=3&x=2')
    expect(normalizeSourceUrl('https://example.org/')).toBe('https://example.org')
    expect(() => normalizeSourceUrl('bad')).toThrow('VALIDATION_ERROR')
    for (const url of ['https://cdn.example.org/x', 'http://1.1.1.1:8080/a', 'https://[2606:4700:4700::1111]/x']) {
      expect(normalizeSourceUrl(url)).toBe(url)
    }
  })

  it('snaps each boundary at the inclusive threshold with a deterministic earlier tie', () => {
    expect(snapToShot(700, [1000, 400])).toBe(400)
    expect(snapToShot(699, [1000])).toBe(699)
    expect(snapRange(980, 2400, [1000, 2500])).toEqual({ startMs: 1000, endMs: 2500 })
    expect(snapRange(980, 1010, [1000])).toEqual({ startMs: 980, endMs: 1010 })
  })
})

it('binds permission scope, excluded asset and native bit(64) comparison in the same PostgreSQL predicate', async () => {
  const phash = '1'.repeat(64)
  const excludeAssetId = randomUUID()
  const actor = { type: 'web' as const, userId: 'contributor', projectSpaceIds: [],
    status: 'ACTIVE' as const, role: 'MEMBER' as const }
  const query = {
    from: () => query,
    where: (filter: SQL) => {
      const statement = new PgDialect().sqlToQuery(filter)
      expect(statement.sql).toContain('PERSONAL_DRAFT')
      expect(statement.sql).toContain('"assets"."owner_id"')
      expect(statement.sql).toMatch(/bit_count\("assets"\."phash" # \$\d+::bit\(64\)\)::int <= 6/)
      expect(statement.sql).not.toContain(phash)
      expect(statement.params).toEqual(expect.arrayContaining([actor.userId, excludeAssetId, phash]))
      return query
    },
    orderBy: () => [{ code: 'A-1', assetId: 'visible', sha256: null, sourceUrl: null, distance: 4 }],
  }
  const db = { select: () => query } as unknown as GlimDb
  expect(await findVisibleDuplicates(db, actor, { phash, excludeAssetId }))
    .toEqual([{ code: 'A-1', assetId: 'visible', matchType: 'PHASH', hammingDistance: 4 }])
})

describe('bookmark ingest', () => {
  const actor = { type: 'web' as const, userId: 'owner', projectSpaceIds: [],
    status: 'ACTIVE' as const, role: 'MEMBER' as const }

  it.each(['file:///tmp/a', 'javascript:foo', 'ftp://example.org/', 'https://u:p@example.org',
    ...['localhost', 'localhost.', 'a.localhost.', 'intranet', 'intranet.', '2130706433', '0x7f000001',
      '0177.0.0.1', '127.1', '0x08080808', '134744072', '010.010.010.010', '0.0.0.0', '127.12.3.4',
      '10.0.0.3', '172.31.0.1', '192.168.1.2', '169.254.169.254', '168.63.129.16', '100.100.100.200', '224.1.1.1',
      '[::1]', '[::]', '[fc00::1]', '[fd12::1]', '[fe80::1]', '[ff02::1]', '[::ffff:8.8.8.8]', '[::ffff:7f00:1]', '[::ffff:0:127.0.0.1]']
      .map(host => 'http://' + host + '/secret'),
  ])('rejects %s before touching storage or the DB', async sourceUrl => {
    const db = {} as GlimDb
    const blocked = { code: 'SSRF_BLOCKED', status: 400 }
    await expect(createAsset(db, actor, { sourceUrl }, 'request')).rejects.toMatchObject(blocked)
    await expect(updateAsset(db, actor, randomUUID(), { sourceUrl }, 'request')).rejects.toMatchObject(blocked)
    await expect(findVisibleDuplicates(db, actor, { sourceUrl })).rejects.toMatchObject(blocked)
  })

  it('allocates after taking the transaction lock and ignores legacy code lengths', async () => {
    const statements: string[] = []
    let maximum: number | null = null
    const tx = { execute: async (query: SQL) => {
      statements.push(new PgDialect().sqlToQuery(query).sql)
      return { rows: [{ maximum }] }
    } } as unknown as GlimTx
    expect(await nextAssetCode(tx)).toBe('A-1001')
    expect(statements[0]).toContain("pg_advisory_xact_lock(hashtext('glim.asset_code'))")
    expect(statements[1]).toContain("where code ~ '^A-[0-9]{1,9}$'")
    maximum = 1079
    expect(await nextAssetCode(tx)).toBe('A-1080')
    expect(await nextAssetCode({} as GlimTx)).toMatch(/^A-[1-9][0-9]{5}$/)
  })

  it('creates an immediately ready public URL reference and no media version', async () => {
    const writes: unknown[] = []
    const db = {
      transaction: (fn: (tx: unknown) => unknown) => fn(db),
      select: () => ({ from: (table: unknown) => ({ where: () => ({
        for: () => table === users ? [actor] : [], orderBy: () => [],
      }) }) }),
      insert: (table: unknown) => ({ values: (row: object) => {
        writes.push(table)
        const base = table === assets ? { status: 'ACTIVE', origin: 'TEAM', currentVersion: 1, processError: null, width: null,
          height: null, durationMs: null, sha256: null, phash: null, thumbHash: null, dominantColors: [],
          isFeatured: false, citationCount: 0, updatedAt: new Date() } : { id: randomUUID() }
        return { returning: () => [{ ...base, ...row, createdAt: new Date() }] }
      } }),
    } as unknown as GlimDb
    const { asset } = await createAsset(db, actor, { sourceUrl: 'https://example.com/x' }, 'request')
    expect(asset).toMatchObject({ processState: 'READY', sourceDomain: 'example.com', completeness: 10 })
    expect(asset.code).toMatch(/^A-[0-9]{4,7}$/)
    expect(writes).toEqual([assets, domainEvents, auditLogs])
  })
})
