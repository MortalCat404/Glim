import { randomUUID } from 'node:crypto'
import type { GlimDb } from '@glim/db'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { snapRange, snapToShot } from '../../../../../apps/web/src/features/inbox/snapping.js'
import { computeCompleteness, extractBasicSearchTokens, findVisibleDuplicates, inferDefaultLicense, normalizeSourceUrl } from '../index.js'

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
    expect(tokens.split(' ')).toEqual(['镜头', '光线', 'soft', 'light', 'slow', 'example.org'])
    expect(extractBasicSearchTokens({})).toBe('')
  })

  it('canonicalizes URL comparisons while retaining meaningful parameters and case-sensitive paths', () => {
    expect(normalizeSourceUrl('HTTPS://EXAMPLE.org:443/A/?UTM_source=a&x=2&fbclid=k&gclid=z&b=3#top'))
      .toBe('https://example.org/A?b=3&x=2')
    expect(normalizeSourceUrl('https://example.org/')).toBe('https://example.org')
    for (const url of ['https://alice:password@example.org', 'file:///foo', 'javascript:foo', 'bad']) {
      expect(() => normalizeSourceUrl(url)).toThrow('VALIDATION_ERROR')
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
