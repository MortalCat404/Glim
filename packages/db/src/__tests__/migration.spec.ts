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
