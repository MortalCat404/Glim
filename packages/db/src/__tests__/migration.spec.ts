import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (name: string) => readFileSync(new URL(`../../drizzle/${name}`, import.meta.url), 'utf8')
const up = read('0000_wave0_foundation.sql')
const down = read('0000_wave0_foundation.down.sql')
const snapshot: {
  tables: Record<string, { name: string; columns: Record<string, unknown> }>
  enums: Record<string, { name: string; values: string[] }>
} = JSON.parse(read('meta/0000_snapshot.json'))

it('records the foundation columns and enum labels in the initial snapshot', () => {
  const definitions = up.split('--> statement-breakpoint').map(statement => statement.trim())
  expect(Object.keys(snapshot.tables)).toHaveLength(20)
  expect(Object.keys(snapshot.enums)).toHaveLength(25)
  for (const { name, columns } of Object.values(snapshot.tables)) {
    const definition = definitions.find(sql => sql.startsWith(`CREATE TABLE "public"."${name}" (`))
    expect(definition, name).toBeDefined()
    const names = Array.from((definition ?? '').matchAll(/^  "(\w+)" /gm), m => m[1])
    expect(names).toEqual(Object.keys(columns))
  }
  for (const { name, values } of Object.values(snapshot.enums)) {
    expect(definitions).toContain(`CREATE TYPE "public"."${name}" AS ENUM ('${values.join("', '")}');`)
  }
})

it('creates both sides before adding each FK and drops dependents first without CASCADE', () => {
  const fk = /ALTER TABLE "public"\."(\w+)" ADD CONSTRAINT "\w+"\s+FOREIGN KEY \("\w+"\) REFERENCES "public"\."(\w+)"/g
  const keys = [...up.matchAll(fk)]
  expect(keys).toHaveLength(41)
  const position = (sql: string, statement: string) => {
    const offset = sql.indexOf(statement)
    expect(offset, statement).toBeGreaterThanOrEqual(0)
    return offset
  }
  for (const match of keys) {
    const [, from, to] = match
    for (const table of [from, to]) {
      expect(position(up, `CREATE TABLE "public"."${table}"`)).toBeLessThan(match.index)
    }
    if (from !== to) {
      const child = position(down, `DROP TABLE IF EXISTS "public"."${from}"`)
      const parent = position(down, `DROP TABLE IF EXISTS "public"."${to}"`)
      expect(child).toBeLessThan(parent)
    }
  }
  expect(down).not.toMatch(/\bCASCADE\b/i)
  expect(down.lastIndexOf('DROP TABLE IF EXISTS "public"')).toBeLessThan(down.indexOf('DROP TYPE'))
})

it('retains native hashes, text search and the partial favorite constraint', () => {
  expect(up.match(/"phash" bit\(64\)/g)).toHaveLength(2)
  expect(up.match(/USING gin \("search_vector"\)/g)).toHaveLength(2)
  expect(up.match(/USING gin \("search_tokens" gin_trgm_ops\)/g)).toHaveLength(2)
  expect(up).toContain('CREATE UNIQUE INDEX "collections_one_favorite_per_user_idx" ' +
    'ON "public"."collections" ("owner_id") WHERE "is_favorite" = true;')
})

it('only adds Better Auth tables and binds both opaque token types to grants', () => {
  const auth = read('0001_wave1_auth.sql')
  const rollback = read('0001_wave1_auth.down.sql')
  const latest = JSON.parse(read('meta/0001_snapshot.json'))
  const journal = JSON.parse(read('meta/_journal.json'))
  expect(latest.prevId).toBe(JSON.parse(read('meta/0000_snapshot.json')).id)
  expect(latest.enums).toEqual(snapshot.enums)
  expect(Object.keys(latest.tables)).toHaveLength(30)
  for (const [key, table] of Object.entries(snapshot.tables)) expect(latest.tables[key]).toEqual(table)
  expect(rollback).toContain(`WHERE created_at = ${journal.entries[1].when};`)
  expect(rollback).not.toMatch(/\bCASCADE\b/i)
  for (const kind of ['access', 'refresh']) {
    expect(auth).toContain(`oauth_${kind}_tokens_grant_id_agent_grants_id_fk`)
    expect(rollback.indexOf(`"oauth_${kind}_tokens"`)).toBeLessThan(rollback.indexOf('"sessions"'))
  }
})

it('expands domain_slug to ten domains with a clean non-CASCADE rollback', () => {
  const domainUp = read('0002_domain_expansion.sql')
  const domainDown = read('0002_domain_expansion.down.sql')
  const latest = JSON.parse(read('meta/0002_snapshot.json'))
  const journal = JSON.parse(read('meta/_journal.json'))
  expect(latest.prevId).toBe(JSON.parse(read('meta/0001_snapshot.json')).id)
  expect(latest.enums['public.domain_slug'].values).toEqual([
    'camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography',
    'ui_component', 'art_style', 'diagram',
  ])
  expect(domainUp).toContain("ADD VALUE 'ui_component'")
  expect(domainUp).toContain("ADD VALUE 'art_style'")
  expect(domainUp).toContain("ADD VALUE 'diagram'")
  expect(domainDown).toContain(`WHERE created_at = ${journal.entries[2].when};`)
  expect(domainDown).not.toMatch(/\bCASCADE\b/i)
})

it('adds web_interaction to domain_slug with a clean non-CASCADE rollback', () => {
  const webUp = read('0003_web_interaction_domain.sql')
  const webDown = read('0003_web_interaction_domain.down.sql')
  const latest = JSON.parse(read('meta/0003_snapshot.json'))
  const journal = JSON.parse(read('meta/_journal.json'))
  expect(latest.prevId).toBe(JSON.parse(read('meta/0002_snapshot.json')).id)
  expect(latest.enums['public.domain_slug'].values).toEqual([
    'camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography',
    'ui_component', 'art_style', 'diagram', 'web_interaction',
  ])
  expect(webUp).toContain("ADD VALUE 'web_interaction'")
  expect(webDown).toContain(`WHERE created_at = ${journal.entries[3].when};`)
  expect(webDown).not.toMatch(/\bCASCADE\b/i)
})

it('adds asset_origin enum, column and index with a clean non-CASCADE rollback', () => {
  const originUp = read('0004_asset_origin.sql')
  const originDown = read('0004_asset_origin.down.sql')
  const latest = JSON.parse(read('meta/0004_snapshot.json'))
  const journal = JSON.parse(read('meta/_journal.json'))
  expect(latest.prevId).toBe(JSON.parse(read('meta/0003_snapshot.json')).id)
  expect(latest.enums['public.asset_origin'].values).toEqual(['TEAM', 'SEED'])
  expect(originUp).toContain(`CREATE TYPE "public"."asset_origin" AS ENUM('TEAM', 'SEED');`)
  expect(originUp).toContain(`ADD COLUMN "origin" "asset_origin" DEFAULT 'TEAM' NOT NULL;`)
  expect(originUp).toContain('INDEX "assets_origin_idx"')
  expect(originDown).toContain(`WHERE created_at = ${journal.entries[4].when};`)
  expect(originDown).not.toMatch(/\bCASCADE\b/i)
})

it('adds only the two partial asset search indexes and rolls both back independently', () => {
  const indexes = read('0005_asset_search_indexes.sql')
  const rollback = read('0005_asset_search_indexes.down.sql')
  const journal = JSON.parse(read('meta/_journal.json'))
  expect(JSON.parse(read('meta/0005_snapshot.json')).prevId).toBe(JSON.parse(read('meta/0004_snapshot.json')).id)
  expect(indexes.split('--> statement-breakpoint').map(s => s.trim())).toEqual([
    'CREATE INDEX "assets_source_domain_idx" ON "assets" USING btree ("source_domain") WHERE "assets"."source_domain" IS NOT NULL;',
    'CREATE INDEX "assets_unindexed_search_idx" ON "assets" USING btree ("id") WHERE "assets"."search_vector" IS NULL;',
  ])
  expect(rollback).toContain('DROP INDEX IF EXISTS "public"."assets_source_domain_idx";')
  expect(rollback).toContain('DROP INDEX IF EXISTS "public"."assets_unindexed_search_idx";')
  expect(rollback).toContain(`WHERE created_at = ${journal.entries[5].when};`)
  expect(rollback).not.toMatch(/\bCASCADE\b/i)
})
