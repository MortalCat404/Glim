import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as C from '@glim/contracts'
import { is } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { getTableConfig, isPgEnum, PgTable } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { createDb, createPool } from '../client.js'
import * as schema from '../schema/index.js'

const authTables = [
  'sessions', 'accounts', 'verifications', 'oauth_clients', 'oauth_resources',
  'oauth_client_resources', 'oauth_consents', 'oauth_refresh_tokens', 'oauth_access_tokens',
  'oauth_client_assertions',
]
const expectedTables = [
  ...authTables,
  'users', 'user_invites', 'password_resets', 'external_identities', 'agent_grants',
  'spaces', 'space_members', 'domains', 'techniques', 'technique_relations',
  'assets', 'asset_versions', 'annotations', 'collections', 'collection_items',
  'citations', 'upload_sessions', 'audit_logs', 'system_settings', 'domain_events',
].sort()
const expectedEnums = {
  user_role: C.UserRoleSchema.options,
  user_status: C.UserStatusSchema.options,
  space_type: C.SpaceTypeSchema.options,
  license_type: C.LicenseTypeSchema.options,
  media_type: C.MediaTypeSchema.options,
  motion_entry_kind: C.MotionEntryKindSchema.options,
  asset_status: C.AssetStatusSchema.options,
  process_state: C.ProcessStateSchema.options,
  annotation_state: C.AnnotationStateSchema.options,
  annotation_scope_type: C.AnnotationScopeTypeSchema.options,
  technique_relation_type: C.TechniqueRelationTypeSchema.options,
  technique_status: C.TechniqueStatusSchema.options,
  storage_driver: C.StorageDriverSchema.options,
  upload_session_status: C.UploadSessionStatusSchema.options,
  citation_source: C.CitationSourceSchema.options,
  prompt_target: C.PromptTargetSchema.options,
  locale: C.LocaleSchema.options,
  domain_slug: C.DomainSlugSchema.options,
  audit_action: C.AuditActionSchema.options,
  audit_outcome: C.AuditOutcomeSchema.options,
  audit_actor_type: C.AuditEventInputSchema.shape.actorType.options,
  audit_resource_type: C.AuditEventInputSchema.shape.resourceType.unwrap().options,
  mcp_tool_name: C.McpToolNameSchema.options,
  system_setting_key: C.SystemSettingKeySchema.options,
  domain_event_type: C.DomainEventTypeSchema.options,
}

const objects: unknown[] = Object.values(schema)
const tables = objects.flatMap(value => is(value, PgTable) ? [getTableConfig(value)] : [])
const enums = objects.filter(isPgEnum)
const folder = new URL('../../drizzle/', import.meta.url)
const up = readFileSync(new URL('0000_wave0_foundation.sql', folder), 'utf8')
const down = readFileSync(new URL('0000_wave0_foundation.down.sql', folder), 'utf8')

const authUp = readFileSync(new URL('0001_wave1_auth.sql', folder), 'utf8')
const authDown = readFileSync(new URL('0001_wave1_auth.down.sql', folder), 'utf8')

describe('Wave 1A schema', () => {
  it('exports the 30 application tables and exactly the 25 contract enums', () => {
    expect(tables.map(t => t.name).sort()).toEqual(expectedTables)
    expect(enums).toHaveLength(25)
    expect(Object.fromEntries(enums.map(e => [e.enumName, e.enumValues]))).toEqual(expectedEnums)
  })

  it('preserves native vector and binary hash types', () => {
    expect(schema.assets.phash.getSQLType()).toBe('bit(64)')
    expect(schema.assetVersions.phash.getSQLType()).toBe('bit(64)')
    expect(schema.assets.searchVector.getSQLType()).toBe('tsvector')
    expect(schema.techniques.searchVector.getSQLType()).toBe('tsvector')
  })

  it('loads only the UP statements through the Drizzle journal', () => {
    const migrations = readMigrationFiles({ migrationsFolder: fileURLToPath(folder) })
    expect(migrations).toHaveLength(2)
    expect(migrations[1]?.sql).toEqual(authUp.split('--> statement-breakpoint'))
    expect(migrations[0]?.sql).toEqual(up.split('--> statement-breakpoint'))
    expect(up).toMatch(/^CREATE EXTENSION IF NOT EXISTS pg_trgm;/)
  })

  it('creates and removes the exact tables and ordered enum values', () => {
    const names = (sql: string, pattern: RegExp) => Array.from(sql.matchAll(pattern), m => m[1]).sort()
    expect(names(up + authUp, /CREATE TABLE (?:"public"\.)?"(\w+)"/g)).toEqual(expectedTables)
    expect(names(down + authDown, /DROP TABLE IF EXISTS "public"\."(\w+)"/g)).toEqual(expectedTables)
    const enumNames = Object.keys(expectedEnums).sort()
    expect(names(up, /CREATE TYPE "public"\."(\w+)"/g)).toEqual(enumNames)
    expect(names(down, /DROP TYPE IF EXISTS "public"\."(\w+)"/g)).toEqual(enumNames)
    for (const [name, options] of Object.entries(expectedEnums)) {
      const values = options.map(option => `'${option}'`).join(', ')
      expect(up).toContain(`CREATE TYPE "public"."${name}" AS ENUM (${values});`)
    }
    expect(down).toContain('DROP TABLE IF EXISTS "drizzle"."__drizzle_migrations";')
    expect(down).toContain('DROP SCHEMA IF EXISTS "drizzle";')
  })

  it('includes every declared check, foreign key and index', () => {
    for (const table of tables) {
      const migration = authTables.includes(table.name) ? authUp : up
      for (const check of table.checks) expect(migration).toContain(`CONSTRAINT "${check.name}" CHECK`)
      for (const fk of table.foreignKeys) expect(migration).toContain(`ADD CONSTRAINT "${fk.getName()}"`)
      for (const index of table.indexes) expect(migration.replaceAll('"public".', '')).toContain(`INDEX "${index.config.name}" ON "${table.name}"`)
    }
  })

  it('accepts a caller-owned pool without connecting and rejects missing configuration', async () => {
    expect(() => createPool('')).toThrow('DATABASE_URL')
    const pool = createPool('postgresql://localhost/glim_test')
    try {
      expect(createDb(pool).$client).toBe(pool)
      expect(pool.totalCount).toBe(0)
    } finally {
      await pool.end()
    }
  })
})
