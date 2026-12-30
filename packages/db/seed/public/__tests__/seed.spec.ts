import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DomainSlugSchema, MotionParamsSchema, TechniqueDtoSchema } from '@glim/contracts'
import { sql } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { createDb, schema, users } from '../../../src/index.js'
import {
  PUBLIC_COLLECTIONS, PUBLIC_DOMAINS, PUBLIC_MOTION_DEMOS, PUBLIC_TECHNIQUES,
  PUBLIC_TECHNIQUE_RELATIONS, RETIRED_PUBLIC_TECHNIQUES, seedPublicCatalog,
} from '../index.js'
import { MOTION_PROMPT, retiredTechniqueFor, seedId, techniqueFor } from '../catalog.js'

const directory = fileURLToPath(new URL('../', import.meta.url))

// Use the actual sandbox transform when the full workspace is installed.
// The DB package also supports filtered installs without the sandbox.
const sandbox = createRequire(new URL('../../../../../apps/sandbox/package.json', import.meta.url))
function compiler() {
  try { return sandbox.resolve('sucrase') }
  catch { return null }
}
const sucrase = compiler()

describe('Public seed pack', () => {
  it('matches the canonical domain order, codes, distribution and bilingual contract', () => {
    expect(PUBLIC_DOMAINS.map(d => d.slug)).toEqual(DomainSlugSchema.options)
    expect(PUBLIC_DOMAINS.map(d => d.id)).toEqual(DomainSlugSchema.options.map((_, i) =>
      `be16a197-b268-4599-8530-${String(i + 1).padStart(12, '0')}`))
    expect(PUBLIC_TECHNIQUES).toHaveLength(232)
    expect(RETIRED_PUBLIC_TECHNIQUES).toHaveLength(36)
    expect(PUBLIC_DOMAINS.map(d => PUBLIC_TECHNIQUES.filter(t => t.domainId === d.id).length))
      .toEqual([47, 25, 0, 0, 47, 0, 0, 0, 31, 24, 58])
    expect(new Set(PUBLIC_TECHNIQUES.map(t => t.id)).size).toBe(232)
    expect(PUBLIC_TECHNIQUES.some(t => t.domainSlug === 'ui_component')).toBe(false)
    expect(PUBLIC_TECHNIQUES.some(t => t.upstreamAttribution === 'Glim Original (Apache-2.0)')).toBe(false)
    for (const item of PUBLIC_TECHNIQUES) {
      const { domainSlug, upstreamAttribution, ...fields } = item
      expect(item.code).toMatch(/^T-\d+$/)
      expect(item.id).toBe(seedId(item.code))
      expect(item.domainId).toBe(PUBLIC_DOMAINS.find(d => d.slug === domainSlug)?.id)
      TechniqueDtoSchema.parse({ ...fields, demoAssetId: null, status: 'ACTIVE', mergedIntoId: null })
      expect(new Set(item.aliasesZh).size).toBeGreaterThanOrEqual(3)
      expect(new Set(item.aliasesEn).size).toBeGreaterThanOrEqual(2)
      expect(item.rhythmTags.length).toBeGreaterThan(0)
      for (const field of ['name', 'summary', 'implementationGuide', 'promptSnippet'] as const) {
        expect(item[`${field}Zh`]).toMatch(/\p{Script=Han}/u)
        expect(item[`${field}En`]).toMatch(/[A-Za-z]/)
      }
      expect(item.promptSnippetEn + item.promptSnippetZh).not.toMatch(/[{}]/)
      expect(typeof upstreamAttribution).toBe('object')
      if (typeof upstreamAttribution === 'object') expect(upstreamAttribution).toMatchObject(MOTION_PROMPT)
    }
    const allCodes = [...PUBLIC_TECHNIQUES, ...RETIRED_PUBLIC_TECHNIQUES]
      .map(t => Number(t.code.slice(2)))
      .sort((a, b) => a - b)
    expect(allCodes).toEqual(Array.from({ length: 268 }, (_, i) => i + 1))
  })

  it('keeps reciprocal comparisons, distinct endpoints and no duplicate directed rows', () => {
    const rows = PUBLIC_TECHNIQUE_RELATIONS
    const ids = new Set(PUBLIC_TECHNIQUES.map(t => t.id))
    const edges = new Set(rows.map(r => [r.type, r.techniqueId, r.relatedTechniqueId].join('/')))
    expect(edges.size).toBe(rows.length)
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length)
    expect(rows.filter(r => r.type === 'CONFUSABLE').length).toBe(160)
    expect(rows.filter(r => r.type === 'RELATED').length).toBe(102)
    for (const row of rows) {
      expect(ids.has(row.techniqueId) && ids.has(row.relatedTechniqueId)).toBe(true)
      expect(row.techniqueId).not.toBe(row.relatedTechniqueId)
      expect(edges.has([row.type, row.relatedTechniqueId, row.techniqueId].join('/'))).toBe(true)
      expect(row.comparisonNoteZh).toMatch(/\p{Script=Han}/u)
      expect(row.comparisonNoteEn).toMatch(/[a-z]/i)
    }
  })

  it('covers all 264 Motion Prompt #001-#264 entries across 11 packs, 1 unpinned UI Components collection and 8 feature slots', () => {
    expect(PUBLIC_MOTION_DEMOS.length).toBe(264)
    expect(PUBLIC_MOTION_DEMOS.every(d => d.licenseType === 'COMMERCIAL')).toBe(true)
    const covered = new Set(PUBLIC_MOTION_DEMOS.filter(d => d.primaryDemo).flatMap(d => d.techniqueCodes))
    const expectedTechniques = PUBLIC_TECHNIQUES.map(t => t.code)
    expect(covered).toEqual(new Set(expectedTechniques))

    // Every single Motion Prompt #001-#264 entry must map 1-to-1 to a runnable UI_MOTION demo.
    const mpIds = PUBLIC_MOTION_DEMOS.map(d => d.motionParams.extra?.motionPromptId).filter((v): v is string => typeof v === 'string')
    expect(mpIds.sort()).toEqual(Array.from({ length: 264 }, (_, i) => String(i + 1).padStart(3, '0')))

    // Every upstream pack #01..#24 identifier must appear across active or retired metadata.
    const upstreamIds = new Set([...PUBLIC_TECHNIQUES, ...RETIRED_PUBLIC_TECHNIQUES].flatMap(t =>
      typeof t.upstreamAttribution === 'object'
        ? [t.upstreamAttribution.id, 'additionalId' in t.upstreamAttribution ? t.upstreamAttribution.additionalId : undefined]
        : [],
    ).filter((v): v is string => typeof v === 'string'))
    for (const pack of ['motion', 'camera', 'ui', 'lp', 'photo', 'motion2', 'lp2', 'camera2', 'artstyle', 'diagram', 'lp3']) {
      for (let i = 1; i <= 24; i++) {
        const n = String(i).padStart(2, '0')
        expect(upstreamIds.has(`${pack}#${n}`), `${pack}#${n}`).toBe(true)
      }
    }

    // Keep only UI Components as an unpinned shared collection (24 distinct ordered demos).
    expect(PUBLIC_COLLECTIONS).toHaveLength(1)
    expect(PUBLIC_COLLECTIONS[0]?.slug).toBe('pack-ui')
    for (const collection of PUBLIC_COLLECTIONS) {
      expect(collection.isShared).toBe(true)
      expect(collection.isPinned).toBe(false)
      expect(collection.items).toHaveLength(24)
      expect(new Set(collection.items.map(i => i.assetId)).size).toBe(24)
    }

    expect(PUBLIC_MOTION_DEMOS.filter(d => d.isFeatured).map(d => d.featuredRank).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(new Set(PUBLIC_MOTION_DEMOS.map(d => d.id)).size).toBe(264)
    expect(new Set(PUBLIC_MOTION_DEMOS.map(d => d.code)).size).toBe(264)
    for (const asset of PUBLIC_MOTION_DEMOS) {
      expect(asset.code).toMatch(/^A-\d+$/)
      expect(asset.id).toBe(seedId(asset.code))
      for (const techCode of asset.techniqueCodes) expect(techniqueFor(techCode)).toBeDefined()
      if ('retiredTechniqueCode' in asset && asset.retiredTechniqueCode) {
        expect(retiredTechniqueFor(asset.retiredTechniqueCode)).toBeDefined()
      }
      expect(asset.whySaved.trim()).toBeTruthy()
    }
  })

  it.each(PUBLIC_MOTION_DEMOS)('checks $code as TSX without executing code in the host', demo => {
    expect(demo.mediaType).toBe('UI_MOTION')
    expect(demo.motionKind).toBe('CODE')
    MotionParamsSchema.parse(demo.motionParams)
    expect(demo.motionParams.specPoints?.length ?? 0, `${demo.code} specPoints`).toBeGreaterThanOrEqual(2)
    expect(demo.motionParams.askAi?.trim().length ?? 0, `${demo.code} askAi`).toBeGreaterThanOrEqual(20)
    const code = demo.motionCode
    const maxBytes = demo.motionParams.extra?.pack === 'artstyle' ? 256 * 1024 : 32 * 1024
    expect(Buffer.byteLength(code, 'utf8')).toBeLessThan(maxBytes)
    expect(code).not.toMatch(/[\u3040-\u309F\u30A0-\u30FF]/)
    const sourceMeta = demo.retiredTechniqueCode
      ? retiredTechniqueFor(demo.retiredTechniqueCode)
      : techniqueFor(demo.techniqueCodes[0]!)
    const source = sourceMeta.upstreamAttribution
    expect(demo.licenseType).toBe('COMMERCIAL')
    expect(demo.sourceUrl).toBe(MOTION_PROMPT.url)
    expect(typeof source).toBe('object')
    if (typeof source === 'object') {
      const validIds = [source.id, 'additionalId' in source ? source.additionalId : undefined].filter(Boolean)
      expect(validIds.map(id => `// Motion Prompt ${id} · MIT License — ${source.copyright}`))
        .toContain(code.split('\n')[0])
    }
    expect(code).toContain('export default function Demo()')
    expect(code).toContain('cancelAnimationFrame')
    expect(code).toContain('data-paused')
    expect(code).toContain('data-reduced-motion')
    expect(code).toContain('prefers-reduced-motion')
    expect(code).not.toContain('willReadFrequently')
    if (demo.motionParams.extra?.pack === 'artstyle') expect(code).not.toContain('.filter =')
    expect(code).not.toMatch(/https?:\/\/|\b(?:eval|fetch|XMLHttpRequest|require|WebSocket|Function)\b|\bimport\s*\(/)
    const parsed = ts.createSourceFile('demo.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    // Gates G1 & G2: inspect AST-decoded string & template literals (catches \uXXXX escapes and pure-kanji JP).
    const kanaRe = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
    const canvasCjkRe = /[\p{Script=Han}\u3001\u3002\u30fb\uff01\u301c¥]/u
    const checkDecodedLiterals = (node: ts.Node) => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        const text = node.text
        expect(text, `${demo.code} decoded kana`).not.toMatch(kanaRe)
        const inAriaLabel = Boolean(
          node.parent && (
            (ts.isJsxAttribute(node.parent) && node.parent.name.getText(parsed) === 'aria-label') ||
            (ts.isJsxExpression(node.parent) && node.parent.parent && ts.isJsxAttribute(node.parent.parent)
              && node.parent.parent.name.getText(parsed) === 'aria-label')
          ),
        )
        if (!inAriaLabel) {
          expect(text, `${demo.code} canvas visible CJK/JP literal`).not.toMatch(canvasCjkRe)
        }
      }
      ts.forEachChild(node, checkDecodedLiterals)
    }
    checkDecodedLiterals(parsed)
    for (const node of parsed.statements) {
      expect(ts.isImportEqualsDeclaration(node) || ts.isExportDeclaration(node)).toBe(false)
      if (ts.isImportDeclaration(node)) {
        expect(['react', 'motion/react', 'lucide-react']).toContain(node.moduleSpecifier.getText(parsed).slice(1, -1))
      }
    }
    const result = ts.transpileModule(code, { fileName: 'demo.tsx', reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2023 } })
    expect(result.diagnostics).toEqual([])
    if (sucrase) {
      const output = sandbox(sucrase).transform(code, { transforms: ['typescript', 'jsx', 'imports'], production: true })
      expect(output.code).toContain('exports.default')
    }
  })

  it('keeps machine paths, private URLs and credential material out of all seed sources', async () => {
    for (const name of await readdir(directory, { recursive: true })) {
      if (!name.endsWith('.ts')) continue
      const text = await readFile(join(directory, name), 'utf8')
      expect(text, name).not.toMatch(/\/(?:Users|tmp|home)\/|[A-Z]:\\Users\\|file:\/\/|\.(?:corp|internal)\b/i)
      expect(text, name).not.toMatch(/(?:sk|ghp)[_-][a-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/i)
      expect(text, name).not.toMatch(/(?:password|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['"][^'"]+['"]/i)
      for (const [url] of text.matchAll(/https?:\/\/[a-z0-9.-]+/gi)) {
        expect(['github.com', 'glim.invalid', 'glim-sandbox.invalid']).toContain(new URL(url).hostname)
      }
    }
    const notice = await readFile(new URL('../../../../../NOTICE', import.meta.url), 'utf8')
    for (const pack of ['motion', 'camera', 'ui', 'lp', 'photo', 'motion2', 'lp2', 'camera2', 'artstyle', 'diagram', 'lp3']) {
      expect(notice).toContain(`${pack} #01–24`)
    }
    expect(notice).toContain(MOTION_PROMPT.copyright)
    expect(notice).toContain('Permission is hereby granted, free of charge')
    expect(notice).toContain('SOFTWARE IS PROVIDED "AS IS"')
  })
})

it('binds both search indexes and uses the selected owner in Drizzle inserts offline', async () => {
  // Exercise the real SQL builder, recording parameters at the node-postgres
  // boundary. The separate integration test checks actual database semantics.
  for (const ownerUserId of [undefined, 'explicit-owner']) {
    const client = new Client()
    const owner = ownerUserId ?? 'active-admin'
    const inserts = new Map<string, { text: string; params: unknown[] }>()
    Object.assign(client, {
      async query({ text }: { text: string }, params: unknown[]) {
        if (text.includes('from "users"')) {
          expect(params).toContain(ownerUserId ?? 'ADMIN')
          if (!ownerUserId) expect(params).toContain('ACTIVE')
          return { rows: [[owner]] }
        }
        const table = text.match(/^insert into "(\w+)"/)?.[1]
        if (table) inserts.set(table, { text, params })
        return { rows: table ? [[seedId(table)]] : [] }
      },
    })
    const db = drizzle(client, { schema })
    const report = await seedPublicCatalog(db, ownerUserId ? { ownerUserId } : {})
    expect(report).toEqual({
      domains: 11, techniques: 232, relations: PUBLIC_TECHNIQUE_RELATIONS.length,
      motionDemos: 264, collections: 1,
    })
    expect(inserts.has('users')).toBe(false)
    expect(inserts.get('assets')?.params.filter(p => p === owner)).toHaveLength(264)
    expect(inserts.get('assets')?.params.filter(p => p === 'SEED')).toHaveLength(264)
    expect(inserts.get('collections')?.params.filter(p => p === owner)).toHaveLength(1)
    expect(inserts.get('collection_items')?.params.filter(p => p === owner)).toHaveLength(24)
    expect(inserts.get('domain_events')?.params).toEqual(['TAXONOMY_CHANGED', 'ASSET_CHANGED', 'COLLECTION_CHANGED'])
    for (const [name, count] of [['assets', 264], ['techniques', 232]] as const) {
      const insert = inserts.get(name)!
      expect(insert.text.match(/to_tsvector\('simple'/g)).toHaveLength(count)
      expect(insert.params.some(p => typeof p === 'string' && p.includes('果冻弹跳') &&
        p.includes('冻弹') && p.includes('spring overshoot'))).toBe(true)
    }
  }
})

describe.skipIf(!process.env.DATABASE_URL)('PostgreSQL public catalog', () => {
  it('seeds twice in an isolated schema without duplicating data or events', async () => {
    const db = createDb()
    const namespace = 'seed_' + randomUUID().replaceAll('-', '')
    const migrations = readMigrationFiles({ migrationsFolder: fileURLToPath(new URL('../../../drizzle', import.meta.url)) })
    // Apply DDL (including ALTER TYPE ADD VALUE) in committed setup so PG17 permits using new enum labels.
    const setup = await db.$client.connect()
    try {
      await setup.query(`create schema "${namespace}"`)
      await setup.query(`set search_path = "${namespace}", public`)
      for (const migration of migrations) for (const statement of migration.sql) {
        await setup.query(statement.replaceAll('"public".', `"${namespace}".`))
      }
    } finally {
      setup.release()
    }
    const rollback = new Error('Rollback isolated seed schema')
    try {
      await db.transaction(async tx => {
        await tx.execute(sql`set local search_path = ${sql.identifier(namespace)}, public`)
        async function snapshot() {
          const results = await tx.execute(sql`select
            (select count(*)::int from domains) as domains,
            (select count(*)::int from techniques) as techniques,
            (select count(*)::int from techniques where search_vector is not null) as indexed_techniques,
            (select count(*)::int from technique_relations) as relations,
            (select count(*)::int from assets) as assets,
            (select count(*)::int from assets where search_vector is not null) as indexed_assets,
            (select count(*)::int from annotations) as annotations,
            (select count(*)::int from annotations where state='CONFIRMED') as confirmed,
            (select count(*)::int from techniques where demo_asset_id is not null) as linked,
            (select count(*)::int from collections) as collections,
            (select count(*)::int from collection_items) as collection_items,
            (select count(*)::int from users) as users,
            (select count(*)::int from domain_events) as events`)
          return results.rows[0]
        }
        const first = await seedPublicCatalog(tx)
        const counts = await snapshot()
        expect(counts).toEqual({
          domains: 11, techniques: 232, indexed_techniques: 232, relations: PUBLIC_TECHNIQUE_RELATIONS.length,
          assets: 264, indexed_assets: 264, annotations: 260, confirmed: 260, linked: 232,
          collections: 1, collection_items: 24, users: 1, events: 3,
        })
        const seedOrigins = await tx.execute(sql`select count(*)::int as total from assets where origin = 'SEED'`)
        expect(seedOrigins.rows).toEqual([{ total: 264 }])
        expect(await seedPublicCatalog(tx)).toEqual(first)
        expect(await snapshot()).toEqual(counts)
        expect(await tx.select().from(users)).toMatchObject([{
          id: 'seed-system-curator', status: 'DISABLED', role: 'CURATOR', email: 'catalog-seed@glim.invalid',
        }])
        const matches = await tx.execute(sql`select code from assets where
          search_vector @@ plainto_tsquery('simple', '果冻弹跳') and search_vector @@ plainto_tsquery('simple', 'spring')`)
        expect(matches.rows.map(r => r.code).sort()).toEqual(['A-1001', 'A-1082', 'A-1090'])
        const retiredSearch = await tx.execute(sql`select code from assets where
          search_vector @@ plainto_tsquery('simple', '模态对话框')`)
        expect(retiredSearch.rows.map(r => r.code).sort()).toEqual(['A-1080'])

        // Verify re-seed cleanup of previously seeded retired techniques and legacy seed annotations:
        // T-87 (only referenced by legacy seed annotation on A-1080) is deleted and A-1080 re-attaches to T-46;
        // T-88 (still referenced by a user-created annotation on a custom asset) degrades safely to DEPRECATED.
        const retired87 = retiredTechniqueFor('T-87')
        const retired88 = retiredTechniqueFor('T-88')
        await tx.execute(sql`delete from annotations where id = ${seedId('annotation/A-1080')}`)
        await tx.execute(sql`insert into techniques (id, domain_id, code, name_zh, name_en, status, demo_asset_id)
          values
            (${retired87.id}, ${retired87.domainId}, ${retired87.code}, ${retired87.nameZh}, ${retired87.nameEn}, 'ACTIVE', ${seedId('A-1080')}),
            (${retired88.id}, ${retired88.domainId}, ${retired88.code}, ${retired88.nameZh}, ${retired88.nameEn}, 'ACTIVE', ${seedId('A-1081')})`)
        await tx.execute(sql`insert into technique_relations (id, technique_id, related_technique_id, type)
          values (${randomUUID()}, ${retired87.id}, ${techniqueFor('T-46').id}, 'RELATED')`)
        await tx.execute(sql`insert into annotations (id, asset_id, technique_id, state, scope_type, created_by, confirmed_by, confirmed_at)
          values (${seedId('annotation/A-1080')}, ${seedId('A-1080')}, ${retired87.id}, 'CONFIRMED', 'WHOLE', 'seed-system-curator', 'seed-system-curator', now())`)
        const customAssetId = randomUUID()
        await tx.execute(sql`insert into assets (id, code, owner_id, space_type, media_type, process_state, title, license_type)
          values (${customAssetId}, 'A-9999', 'seed-system-curator', 'TEAM_PUBLIC', 'IMAGE', 'READY', 'User Asset', 'INTERNAL_ORIGINAL')`)
        await tx.execute(sql`insert into annotations (id, asset_id, technique_id, state, scope_type, created_by, confirmed_by, confirmed_at)
          values (${randomUUID()}, ${customAssetId}, ${retired88.id}, 'CONFIRMED', 'WHOLE', 'seed-system-curator', 'seed-system-curator', now())`)

        await seedPublicCatalog(tx)
        const retiredCheck = await tx.execute(sql`select code, status, demo_asset_id from techniques where code in ('T-87', 'T-88') order by code`)
        expect(retiredCheck.rows).toEqual([{ code: 'T-88', status: 'DEPRECATED', demo_asset_id: null }])
        const reattached = await tx.execute(sql`select t.code from annotations a join techniques t on t.id = a.technique_id where a.id = ${seedId('annotation/A-1080')}`)
        expect(reattached.rows).toEqual([{ code: 'T-46' }])
        await tx.execute(sql`delete from assets where id = ${customAssetId}`)
        await tx.execute(sql`delete from techniques where code = 'T-88'`)
        await tx.execute(sql`delete from domain_events where id not in (select id from domain_events order by occurred_at asc limit 3)`)
        throw rollback
      })
    } catch (error) {
      if (error !== rollback) throw error
    } finally {
      await db.execute(sql`drop schema if exists ${sql.identifier(namespace)} cascade`)
      await db.$client.end()
    }
  }, 60_000)
})

// Optional browser check against an existing runner build. Route both sites
// in memory. Each snippet gets a new opaque realm and a one-use channel.
it.skipIf(!process.env.GLIM_TEST_SEED_BROWSER)('plays every demo in the isolated runner with non-blank frames and pause/reduced contracts', async () => {
  const { chromium } = await import('playwright')
  const runner = await readFile(new URL('../../../../../apps/sandbox/dist/runner.html', import.meta.url), 'utf8')
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  const browser = await chromium.launch(executablePath ? { executablePath } : {})
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 3 })
    const errors: string[] = []
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`) })
    const origin = 'https://glim.invalid'
    const frameUrl = 'https://glim-sandbox.invalid/runner.html'
    await page.route('**/*', async route => {
      const url = route.request().url()
      if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"></body>' })
      if (url === frameUrl) return route.fulfill({ contentType: 'text/html', body: runner })
      await route.abort()
    })
    await page.goto(origin)
    for (const [idx, { code, motionCode }] of PUBLIC_MOTION_DEMOS.entries()) {
      // Alternate between 4:3 light gallery card (320x240) and 16:9 dark detail stage (640x360) across the catalog.
      const card4x3 = idx % 2 === 0
      const vw = card4x3 ? 320 : 640
      const vh = card4x3 ? 240 : 360
      const theme = card4x3 ? 'light' : 'dark'
      await page.setViewportSize({ width: vw, height: vh })
      const status = await page.evaluate(({ frameUrl, motionCode, vw, vh, theme }) => new Promise<string>((resolve, reject) => {
        document.querySelector('iframe')?.remove()
        const frame = document.createElement('iframe')
        frame.sandbox.add('allow-scripts')
        frame.referrerPolicy = 'no-referrer'
        frame.style.cssText = `width:${vw}px;height:${vh}px;border:0;display:block`
        frame.src = frameUrl
        const channel = new MessageChannel()
        const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('')
        ;(window as unknown as Record<string, unknown>).__testBridge = { frame, channel, nonce }
        let windowReady = false, portReady = false, rendered = false
        const send = () => {
          if (windowReady && portReady) {
            channel.port1.postMessage({ type: 'render', code: motionCode, theme, reducedMotion: false })
          }
        }
        window.addEventListener('message', event => {
          if (event.origin === 'null' && event.source === frame.contentWindow && event.data.nonce === nonce) {
            windowReady = true; send()
          }
        }, { once: true })
        const timeout = setTimeout(() => reject(new Error('Runner timed out')), 4500)
        channel.port1.onmessage = ({ data }) => {
          if (data.type === 'ready' && data.nonce === nonce) {
            portReady = true; send()
          } else if (data.type === 'rendered' && !rendered) {
            rendered = true; clearTimeout(timeout); resolve('rendered')
          } else if (data.type === 'error' || data.type === 'csp-violation') {
            clearTimeout(timeout); reject(new Error(JSON.stringify(data)))
          }
        }
        frame.onload = () => frame.contentWindow!.postMessage({ type: 'glim:sandbox:init', nonce }, '*', [channel.port2])
        document.body.appendChild(frame)
      }), { frameUrl, motionCode, vw, vh, theme })
      expect(status, code).toBe('rendered')
      const child = page.frames().find(f => f !== page.mainFrame())!
      expect(child, code).toBeDefined()
      // Track canvas operations after the synchronous first paint. Initial edge
      // samples are allowed, but steady-state animation must avoid readbacks.
      await child.evaluate(() => {
        const w = window as unknown as { __drawnTexts?: string[]; __spied?: boolean; __readbacks: number }
        w.__drawnTexts = []
        w.__readbacks = 0
        if (!w.__spied) {
          w.__spied = true
          const read = CanvasRenderingContext2D.prototype.getImageData
          CanvasRenderingContext2D.prototype.getImageData = function (...args) {
            w.__readbacks++
            return read.apply(this, args)
          }
          for (const method of ['fillText', 'strokeText'] as const) {
            const orig = CanvasRenderingContext2D.prototype[method]
            CanvasRenderingContext2D.prototype[method] = function (text: string, ...rest: unknown[]) {
              w.__drawnTexts?.push(String(text))
              return (orig as (...args: unknown[]) => unknown).call(this, text, ...rest)
            }
          }
        }
      })
      await page.waitForTimeout(110)
      expect(await child.evaluate(() => (window as unknown as { __readbacks: number }).__readbacks),
        `${code} repeated pixel readback`).toBe(0)

      // Verify full-bleed responsive canvas geometry and non-blank pixel output.
      const sample = () => child.evaluate(() => {
        const cv = document.querySelector('canvas')
        if (!cv) return { width: 0, height: 0, cssW: 0, cssH: 0, distinct: 0, sum: 0, drawnTexts: [] as string[] }
        const rect = cv.getBoundingClientRect()
        const ctx = cv.getContext('2d')!
        const data = ctx.getImageData(0, 0, cv.width, cv.height).data
        const seen = new Set<number>()
        let sum = 0
        for (let i = 0; i < data.length; i += 64) {
          const v = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!
          seen.add(v); sum += data[i]! + data[i + 1]! + data[i + 2]!
        }
        const drawnTexts = ((window as unknown as { __drawnTexts?: string[] }).__drawnTexts ?? []).slice(0, 64)
        return { width: cv.width, height: cv.height, cssW: Math.round(rect.width), cssH: Math.round(rect.height), distinct: seen.size, sum, drawnTexts }
      })
      const live1 = await sample()
      expect(live1.cssW, `${code} full-bleed width`).toBe(vw)
      expect(live1.cssH, `${code} full-bleed height`).toBe(vh)
      const dpr = card4x3 ? 1.5 : 2
      expect(live1.width, `${code} physical width`).toBe(vw * dpr)
      expect(live1.height, `${code} physical height`).toBe(vh * dpr)
      expect(live1.distinct, `${code} blank frame`).toBeGreaterThan(3)
      for (const painted of live1.drawnTexts) {
        expect(painted, `${code} runtime painted text`).not.toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\u3001\u3002\u30fb\uff01\u301c¥]/u)
      }

      // Verify pause sets data-paused="true" and freezes pixel output, and reduced-motion renders non-blank static frame.
      await page.evaluate(() => {
        const { channel } = (window as unknown as Record<string, { channel: MessageChannel }>).__testBridge!
        channel.port1.postMessage({ type: 'pause' })
      })
      await page.waitForTimeout(30)
      expect(await child.evaluate(() => document.documentElement.dataset.paused), code).toBe('true')
      const p1 = await sample()
      await page.waitForTimeout(60)
      const p2 = await sample()
      expect(p2.sum, `${code} paused still ticking`).toBe(p1.sum)

      await page.evaluate(({ motionCode, theme }) => new Promise<void>(resolve => {
        const { channel } = (window as unknown as Record<string, { channel: MessageChannel }>).__testBridge!
        channel.port1.onmessage = ({ data }) => { if (data.type === 'rendered') resolve() }
        channel.port1.postMessage({ type: 'render', code: motionCode, theme, reducedMotion: true })
      }), { motionCode, theme })
      expect(await child.evaluate(() => document.documentElement.dataset.reducedMotion), code).toBe('true')
      expect((await sample()).distinct, `${code} reduced-motion blank`).toBeGreaterThan(3)

      await page.evaluate(() => {
        const { frame, channel } = (window as unknown as Record<string, {
          frame: HTMLIFrameElement; channel: MessageChannel
        }>).__testBridge!
        channel.port1.postMessage({ type: 'dispose' })
        channel.port1.close()
        frame.remove()
      })
    }
    expect(errors).toEqual([])
  } finally {
    await browser.close()
  }
}, 240_000)
