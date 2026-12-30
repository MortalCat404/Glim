import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MotionParamsSchema } from '@glim/contracts'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { schema } from '../../../src/index.js'
import { PUBLIC_MOTION_DEMOS } from '../../public/index.js'
import { retiredTechniqueFor, seedId, techniqueFor } from '../../public/catalog.js'
import {
  generateLocalTestMediaDemos, LOCAL_TEST_MEDIA_DEMOS, LOCAL_TEST_MOTION_DEMOS, seedLocalTestFixtures,
} from '../index.js'

const directory = fileURLToPath(new URL('../', import.meta.url))

describe('Local test fixtures (excluded from official public seed pack)', () => {
  it('stays completely disjoint from PUBLIC_MOTION_DEMOS and keeps origin=TEAM / non-featured metadata', () => {
    expect(LOCAL_TEST_MOTION_DEMOS).toHaveLength(2)
    expect(LOCAL_TEST_MEDIA_DEMOS).toHaveLength(21)
    expect(LOCAL_TEST_MEDIA_DEMOS.filter(d => d.mediaType === 'IMAGE')).toHaveLength(13)
    expect(LOCAL_TEST_MEDIA_DEMOS.filter(d => d.mediaType === 'VIDEO')).toHaveLength(8)

    const officialIds = new Set(PUBLIC_MOTION_DEMOS.map(d => d.id))
    const officialCodes = new Set(PUBLIC_MOTION_DEMOS.map(d => d.code))
    const allLocal = [...LOCAL_TEST_MOTION_DEMOS, ...LOCAL_TEST_MEDIA_DEMOS]
    expect(new Set(allLocal.map(d => d.id)).size).toBe(23)
    for (const fixture of allLocal) {
      expect(officialIds.has(fixture.id)).toBe(false)
      expect(officialCodes.has(fixture.code)).toBe(false)
      expect(fixture.id).toBe(seedId(fixture.code))
      expect(fixture.licenseType).toBe('INTERNAL_ORIGINAL')
      expect(fixture.licenseInfo).toBe('Glim Local Test Fixture · Apache-2.0')
      expect(fixture.sourceUrl).toBeNull()
      expect(fixture.primaryDemo).toBe(false)
      for (const code of fixture.techniqueCodes) expect(techniqueFor(code)).toBeDefined()
      if ('retiredTechniqueCode' in fixture && fixture.retiredTechniqueCode) {
        expect(retiredTechniqueFor(fixture.retiredTechniqueCode)).toBeDefined()
      }
    }
    for (const demo of LOCAL_TEST_MOTION_DEMOS) {
      expect(demo.isFeatured).toBe(false)
      expect(demo.featuredRank).toBeNull()
      MotionParamsSchema.parse(demo.motionParams)
      const result = ts.transpileModule(demo.motionCode, {
        fileName: `${demo.code}.tsx`, reportDiagnostics: true,
        compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2023 },
      })
      expect(result.diagnostics).toEqual([])
    }
  })

  it('inserts local fixtures strictly with origin=TEAM and never SEED', async () => {
    const client = new Client()
    const inserts = new Map<string, { text: string; params: unknown[] }>()
    Object.assign(client, {
      async query({ text }: { text: string }, params: unknown[]) {
        if (text.includes('from "users"')) return { rows: [['active-admin']] }
        const table = text.match(/^insert into "(\w+)"/)?.[1]
        if (table) inserts.set(table, { text, params })
        return { rows: table ? [[seedId(table)]] : [] }
      },
    })
    const db = drizzle(client, { schema })
    const report = await seedLocalTestFixtures(db, { withMedia: false })
    expect(report).toEqual({ motionFixtures: 2, mediaFixtures: 0, reclassifiedMedia: 0 })
    expect(inserts.get('assets')?.params.filter(p => p === 'TEAM')).toHaveLength(2)
    expect(inserts.get('assets')?.params.filter(p => p === 'SEED')).toHaveLength(0)
  })

  it.skipIf(!process.env.GLIM_TEST_SEED_MEDIA)('renders and decodes the local media fixtures', async () => {
    const root = await mkdtemp(join(directory, '.media-test-'))
    try {
      const generated = await generateLocalTestMediaDemos(root)
      expect(generated.length).toBe(LOCAL_TEST_MEDIA_DEMOS.length)
      for (const { asset, version } of generated) {
        const video = asset.mediaType === 'VIDEO'
        expect(asset.phash).toMatch(/^[01]{64}$/)
        expect(version.storageKey).toBe(`assets/originals/${asset.id}/1/${asset.sha256}.${video ? 'mp4' : 'png'}`)
        for (const [variant, file] of Object.entries({ original: version, ...version.derivativesManifest })) {
          const path = join(root, file.storageKey)
          const bytes = await readFile(path)
          expect(file.sizeBytes).toBe(bytes.length)
          expect(file.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
          if (path.endsWith('.mp4')) {
            const frames = execFileSync('ffmpeg', ['-v', 'error', '-threads', '2', '-protocol_whitelist', 'file',
              '-f', 'mov', '-i', path, '-an', '-vf', 'scale=16:9', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
            { timeout: 5000, env: { PATH: process.env.PATH } })
            expect(frames.length).toBe(40 * 16 * 9)
          } else if (variant === 'filmstrip' || variant === 'poster') {
            const rgba = execFileSync('ffmpeg', ['-v', 'error', '-threads', '2', '-protocol_whitelist', 'file',
              '-f', 'webp_pipe', '-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
            { maxBuffer: 2_000_000, timeout: 5000, env: { PATH: process.env.PATH } })
            expect(rgba.length).toBe(4 * (variant === 'filmstrip' ? 960 * 432 : asset.width * asset.height))
          }
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)
})
