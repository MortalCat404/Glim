import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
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
  generateMediaDemos, PUBLIC_DOMAINS, PUBLIC_MEDIA_DEMOS, PUBLIC_MOTION_DEMOS, PUBLIC_TECHNIQUES,
  PUBLIC_TECHNIQUE_RELATIONS, seedPublicCatalog,
} from '../index.js'
import { MOTION_PROMPT, seedId, techniqueFor } from '../catalog.js'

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
      `be16a197-b268-4599-8530-00000000000${i + 1}`))
    expect(PUBLIC_TECHNIQUES).toHaveLength(86)
    expect(PUBLIC_DOMAINS.map(d => PUBLIC_TECHNIQUES.filter(t => t.domainId === d.id).length))
      .toEqual([12, 10, 10, 9, 26, 12, 7])
    expect(new Set(PUBLIC_TECHNIQUES.map(t => t.id)).size).toBe(86)
    for (const [i, item] of PUBLIC_TECHNIQUES.entries()) {
      const { domainSlug, upstreamAttribution, ...fields } = item
      expect(item.code).toBe(`T-${i + 1}`)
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
      if (typeof upstreamAttribution === 'object') expect(upstreamAttribution).toMatchObject(MOTION_PROMPT)
    }
  })

  it('keeps reciprocal comparisons, distinct endpoints and no duplicate directed rows', () => {
    const rows = PUBLIC_TECHNIQUE_RELATIONS
    const ids = new Set(PUBLIC_TECHNIQUES.map(t => t.id))
    const edges = new Set(rows.map(r => [r.type, r.techniqueId, r.relatedTechniqueId].join('/')))
    expect(edges.size).toBe(rows.length)
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length)
    expect(rows.filter(r => r.type === 'CONFUSABLE').length).toBeGreaterThanOrEqual(56)
    expect(rows.filter(r => r.type === 'RELATED').length).toBeGreaterThanOrEqual(36)
    for (const row of rows) {
      expect(ids.has(row.techniqueId) && ids.has(row.relatedTechniqueId)).toBe(true)
      expect(row.techniqueId).not.toBe(row.relatedTechniqueId)
      expect(edges.has([row.type, row.relatedTechniqueId, row.techniqueId].join('/'))).toBe(true)
      expect(row.comparisonNoteZh).toMatch(/\p{Script=Han}/u)
      expect(row.comparisonNoteEn).toMatch(/[a-z]/i)
    }
  })

  it('covers all 48 Motion Prompt #01-#48 entries, every motion/typography/camera technique and 8 feature slots', () => {
    expect(PUBLIC_MOTION_DEMOS.length).toBe(58)
    const covered = new Set(PUBLIC_MOTION_DEMOS.map(d => d.techniqueCode))
    const expectedTechniques = PUBLIC_TECHNIQUES.filter(t =>
      ['motion', 'typography', 'camera_movement', 'editing'].includes(t.domainSlug) && t.code !== 'T-58').map(t => t.code)
    expect(covered).toEqual(new Set(expectedTechniques))

    // Every single Motion Prompt #001-#048 entry must map 1-to-1 to a runnable UI_MOTION demo.
    const mpIds = PUBLIC_MOTION_DEMOS.map(d => d.motionParams.extra?.motionPromptId).filter((v): v is string => typeof v === 'string')
    expect(mpIds.sort()).toEqual(Array.from({ length: 48 }, (_, i) => String(i + 1).padStart(3, '0')))

    // Every upstream motion#01..#24 and camera#01..#24 identifier must appear in technique attribution.
    const upstreamIds = new Set(PUBLIC_TECHNIQUES.flatMap(t =>
      typeof t.upstreamAttribution === 'object'
        ? [t.upstreamAttribution.id, 'additionalId' in t.upstreamAttribution ? t.upstreamAttribution.additionalId : undefined]
        : [],
    ).filter((v): v is string => typeof v === 'string'))
    for (let i = 1; i <= 24; i++) {
      const n = String(i).padStart(2, '0')
      expect(upstreamIds.has(`motion#${n}`), `motion#${n}`).toBe(true)
      expect(upstreamIds.has(`camera#${n}`), `camera#${n}`).toBe(true)
    }

    expect(PUBLIC_MOTION_DEMOS.filter(d => d.isFeatured).map(d => d.featuredRank).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    const all = [...PUBLIC_MOTION_DEMOS, ...PUBLIC_MEDIA_DEMOS].sort((a, b) => Number(a.code.slice(2)) - Number(b.code.slice(2)))
    expect(new Set(all.map(d => d.id)).size).toBe(all.length)
    expect(PUBLIC_MEDIA_DEMOS.filter(d => d.mediaType === 'IMAGE').length).toBeGreaterThanOrEqual(12)
    expect(PUBLIC_MEDIA_DEMOS.filter(d => d.mediaType === 'VIDEO').length).toBeGreaterThanOrEqual(8)
    for (const [i, asset] of all.entries()) {
      expect(asset.code).toBe(`A-${1001 + i}`)
      expect(asset.id).toBe(seedId(asset.code))
      expect(techniqueFor(asset.techniqueCode)).toBeDefined()
      expect(asset.whySaved.trim()).toBeTruthy()
    }
  })

  it.each(PUBLIC_MOTION_DEMOS)('checks $code as TSX without executing code in the host', demo => {
    expect(demo.mediaType).toBe('UI_MOTION')
    expect(demo.motionKind).toBe('CODE')
    MotionParamsSchema.parse(demo.motionParams)
    const code = demo.motionCode
    expect(Buffer.byteLength(code, 'utf8')).toBeLessThan(6 * 1024)
    const source = techniqueFor(demo.techniqueCode).upstreamAttribution
    if (demo.licenseType === 'COMMERCIAL') {
      expect(demo.sourceUrl).toBe(MOTION_PROMPT.url)
      expect(typeof source).toBe('object')
      if (typeof source === 'object') {
        const validIds = [source.id, 'additionalId' in source ? source.additionalId : undefined].filter(Boolean)
        expect(validIds.map(id => `// Motion Prompt ${id} · MIT License — ${source.copyright}`))
          .toContain(code.split('\n')[0])
      }
    } else {
      expect(demo.sourceUrl).toBeNull()
      expect(code.split('\n')[0]).toBe('// Glim Public Seed · Apache-2.0')
    }
    expect(code).toContain('export default function Demo()')
    expect(code).toContain('cancelAnimationFrame')
    expect(code).toContain('data-paused')
    expect(code).toContain('data-reduced-motion')
    expect(code).toContain('prefers-reduced-motion')
    expect(code).not.toMatch(/https?:\/\/|\b(?:eval|fetch|XMLHttpRequest|require|WebSocket|Function)\b|\bimport\s*\(/)
    const parsed = ts.createSourceFile('demo.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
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
    expect(notice).toContain('motion #01–24')
    expect(notice).toContain('camera #01–24')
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
      domains: 7, techniques: 86, relations: PUBLIC_TECHNIQUE_RELATIONS.length, motionDemos: 58, mediaDemos: 0,
    })
    expect(inserts.has('users')).toBe(false)
    expect(inserts.get('assets')?.params.filter(p => p === owner)).toHaveLength(58)
    expect(inserts.get('domain_events')?.params).toEqual(['TAXONOMY_CHANGED', 'ASSET_CHANGED'])
    for (const [name, count] of [['assets', 58], ['techniques', 86]] as const) {
      const insert = inserts.get(name)!
      expect(insert.text.match(/to_tsvector\('simple'/g)).toHaveLength(count)
      expect(insert.params.some(p => typeof p === 'string' && p.includes('果冻弹跳') &&
        p.includes('冻弹') && p.includes('spring overshoot'))).toBe(true)
    }
  }
})

it.skipIf(!process.env.GLIM_TEST_SEED_MEDIA)('renders and decodes the local media pack', async () => {
  const root = await mkdtemp(join(directory, '.media-test-'))
  try {
    const started = performance.now()
    const generated = await generateMediaDemos(root)
    console.info(`Rendered ${generated.length} media demos in ${Math.round(performance.now() - started)} ms`)
    expect(generated.length).toBe(PUBLIC_MEDIA_DEMOS.length)
    for (const { asset, version } of generated) {
      const video = asset.mediaType === 'VIDEO'
      expect(asset.phash).toMatch(/^[01]{64}$/)
      expect(version.storageKey).toBe(`assets/originals/${asset.id}/1/${asset.sha256}.${video ? 'mp4' : 'png'}`)
      expect(Object.keys(version.derivativesManifest).sort()).toEqual(video
        ? ['clip_preview', 'filmstrip', 'poster', 'thumb_480', 'thumb_640'] : ['poster', 'thumb_480', 'thumb_640'])
      for (const [variant, file] of Object.entries({ original: version, ...version.derivativesManifest })) {
        if (variant !== 'original') expect(file.storageKey).toBe(
          `assets/derivatives/${asset.id}/1/${variant}.${variant === 'clip_preview' ? 'mp4' : 'webp'}`)
        const path = join(root, file.storageKey)
        const bytes = await readFile(path)
        expect(file.sizeBytes).toBe(bytes.length)
        expect(file.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
        if (path.endsWith('.mp4')) {
          const frames = execFileSync('ffmpeg', ['-v', 'error', '-threads', '2', '-protocol_whitelist', 'file',
            '-f', 'mov', '-i', path, '-an', '-vf', 'scale=16:9', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
          { timeout: 5000, env: { PATH: process.env.PATH } })
          expect(frames.length).toBe(40 * 16 * 9)
          expect(frames.subarray(0, 144).equals(frames.subarray(-144))).toBe(false)
        } else if (variant === 'filmstrip' || variant === 'poster') {
          const rgba = execFileSync('ffmpeg', ['-v', 'error', '-threads', '2', '-protocol_whitelist', 'file',
            '-f', 'webp_pipe', '-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
          { maxBuffer: 2_000_000, timeout: 5000, env: { PATH: process.env.PATH } })
          expect(rgba.length).toBe(4 * (variant === 'filmstrip' ? 960 * 432 : asset.width * asset.height))
        }
      }
    }
    expect(await generateMediaDemos(root)).toEqual(generated)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 60_000)

describe.skipIf(!process.env.DATABASE_URL)('PostgreSQL public catalog', () => {
  it('seeds twice in an isolated schema without duplicating data or events', async () => {
    const db = createDb()
    const namespace = 'seed_' + randomUUID().replaceAll('-', '')
    const migrations = readMigrationFiles({ migrationsFolder: fileURLToPath(new URL('../../../drizzle', import.meta.url)) })
    const rollback = new Error('Rollback isolated seed schema')
    try {
      await db.transaction(async tx => {
        await tx.execute(sql`create schema ${sql.identifier(namespace)}`)
        await tx.execute(sql`set local search_path = ${sql.identifier(namespace)}, public`)
        for (const migration of migrations) for (const statement of migration.sql) {
          await tx.execute(sql.raw(statement.replaceAll('"public".', `"${namespace}".`)))
        }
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
            (select count(*)::int from users) as users,
            (select count(*)::int from domain_events) as events`)
          return results.rows[0]
        }
        const first = await seedPublicCatalog(tx)
        const counts = await snapshot()
        expect(counts).toEqual({
          domains: 7, techniques: 86, indexed_techniques: 86, relations: PUBLIC_TECHNIQUE_RELATIONS.length,
          assets: 58, indexed_assets: 58, annotations: 58, confirmed: 58, linked: 56, users: 1, events: 2,
        })
        expect(await seedPublicCatalog(tx)).toEqual(first)
        expect(await snapshot()).toEqual(counts)
        expect(await tx.select().from(users)).toMatchObject([{
          id: 'seed-system-curator', status: 'DISABLED', role: 'CURATOR', email: 'catalog-seed@glim.invalid',
        }])
        const matches = await tx.execute(sql`select code from assets where
          search_vector @@ plainto_tsquery('simple', '果冻弹跳') and search_vector @@ plainto_tsquery('simple', 'spring')`)
        expect(matches.rows.map(r => r.code).sort()).toEqual(['A-1001', 'A-1024'])
        if (process.env.GLIM_TEST_SEED_MEDIA) {
          const storageRoot = await mkdtemp(join(directory, '.media-db-test-'))
          try {
            await tx.insert(users).values({ id: 'admin', name: 'Admin', role: 'ADMIN', email: 'admin@glim.invalid' })
            const options = { withMedia: true, storageRoot }
            await seedPublicCatalog(tx, options)
            const expanded = await snapshot()
            expect(expanded).toMatchObject({
              assets: 79, indexed_assets: 79, annotations: 79, confirmed: 79, linked: 70, users: 2, events: 4,
            })
            const versions = await tx.execute(sql`select count(*)::int as total from asset_versions v
              join assets a on a.id = v.asset_id and v.version = a.current_version
              where a.owner_id = 'admin' and v.process_state = 'READY' and v.derivatives_manifest ? 'thumb_480'`)
            expect(versions.rows).toEqual([{ total: 21 }])
            await seedPublicCatalog(tx, options)
            await seedPublicCatalog(tx)
            expect(await snapshot()).toEqual(expanded)
          } finally {
            await rm(storageRoot, { recursive: true, force: true })
          }
        }
        throw rollback
      })
    } catch (error) {
      if (error !== rollback) throw error
    } finally {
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
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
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
    for (const { code, motionCode } of PUBLIC_MOTION_DEMOS) {
      const status = await page.evaluate(({ frameUrl, motionCode }) => new Promise<string>((resolve, reject) => {
        document.querySelector('iframe')?.remove()
        const frame = document.createElement('iframe')
        frame.sandbox.add('allow-scripts')
        frame.referrerPolicy = 'no-referrer'
        frame.style.cssText = 'width:640px;height:360px;border:0;display:block'
        frame.src = frameUrl
        const channel = new MessageChannel()
        const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('')
        ;(window as unknown as Record<string, unknown>).__testBridge = { frame, channel, nonce }
        let windowReady = false, portReady = false, rendered = false
        const send = () => {
          if (windowReady && portReady) {
            channel.port1.postMessage({ type: 'render', code: motionCode, theme: 'dark', reducedMotion: false })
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
      }), { frameUrl, motionCode })
      expect(status, code).toBe('rendered')
      const child = page.frames().find(f => f !== page.mainFrame())!
      expect(child, code).toBeDefined()
      await page.waitForTimeout(90)

      // Verify canvas is non-blank (distinct pixel colors across stage) in normal auto-play.
      const sample = () => child.evaluate(() => {
        const cv = document.querySelector('canvas')
        if (!cv) return { width: 0, height: 0, distinct: 0, sum: 0 }
        const ctx = cv.getContext('2d')!
        const data = ctx.getImageData(0, 0, cv.width, cv.height).data
        const seen = new Set<number>()
        let sum = 0
        for (let i = 0; i < data.length; i += 64) {
          const v = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!
          seen.add(v); sum += data[i]! + data[i + 1]! + data[i + 2]!
        }
        return { width: cv.width, height: cv.height, distinct: seen.size, sum }
      })
      const live1 = await sample()
      expect(live1.width, code).toBe(640)
      expect(live1.height, code).toBe(360)
      expect(live1.distinct, `${code} blank frame`).toBeGreaterThan(3)

      // Verify pointer interaction and click inside detail mode without errors.
      await page.mouse.move(260, 170)
      await page.mouse.move(410, 195)
      await page.mouse.click(320, 180)
      await page.waitForTimeout(45)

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

      await page.evaluate(({ motionCode }) => new Promise<void>(resolve => {
        const { channel } = (window as unknown as Record<string, { channel: MessageChannel }>).__testBridge!
        channel.port1.onmessage = ({ data }) => { if (data.type === 'rendered') resolve() }
        channel.port1.postMessage({ type: 'render', code: motionCode, theme: 'dark', reducedMotion: true })
      }), { motionCode })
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
}, 120_000)
