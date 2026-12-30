import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { getTableName, is } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { isPgEnum, PgTable } from 'drizzle-orm/pg-core'
import type { PoolClient } from 'pg'
import { createDb } from './client.js'
import * as schema from './schema/index.js'

const config = { migrationsFolder: fileURLToPath(new URL('../drizzle/', import.meta.url)) }
const searchIndexesDown = await readFile(new URL('../drizzle/0005_asset_search_indexes.down.sql', import.meta.url), 'utf8')
const assetOriginDown = await readFile(new URL('../drizzle/0004_asset_origin.down.sql', import.meta.url), 'utf8')
const webDomainDown = await readFile(new URL('../drizzle/0003_web_interaction_domain.down.sql', import.meta.url), 'utf8')
const domainDown = await readFile(new URL('../drizzle/0002_domain_expansion.down.sql', import.meta.url), 'utf8')
const authDown = await readFile(new URL('../drizzle/0001_wave1_auth.down.sql', import.meta.url), 'utf8')
const down = await readFile(new URL('../drizzle/0000_wave0_foundation.down.sql', import.meta.url), 'utf8')
const objects: unknown[] = Object.values(schema)
const tables = objects.flatMap(value => is(value, PgTable) ? [getTableName(value)] : []).sort()
const enums = objects.flatMap(value => isPgEnum(value) ? [value.enumName] : []).sort()
assert.equal(tables.length, 30)
assert.equal(enums.length, 26)

async function assertCatalog(client: PoolClient, applied: boolean) {
  const relations = await client.query<{ name: string }>(`
    SELECT tablename AS name FROM pg_catalog.pg_tables
    WHERE schemaname = 'public' AND tablename = ANY ($1::text[])`, [tables])
  const types = await client.query<{ name: string }>(`
    SELECT typname AS name FROM pg_catalog.pg_type
    WHERE typnamespace = 'public'::regnamespace AND typtype = 'e' AND typname = ANY ($1::text[])`, [enums])
  assert.deepEqual(relations.rows.map(row => row.name).sort(), applied ? tables : [])
  assert.deepEqual(types.rows.map(row => row.name).sort(), applied ? enums : [])

  if (applied) {
    const journal = await client.query<{ hash: string }>('SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id')
    assert.deepEqual(journal.rows.map(row => row.hash), readMigrationFiles(config).map(file => file.hash))
  } else {
    const result = await client.query("SELECT to_regnamespace('drizzle') IS NULL AS removed")
    assert.equal(result.rows[0]?.removed, true)
  }
}

async function assertPostgres(client: PoolClient) {
  const indexes = await client.query(`
    SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'assets'
      AND indexname IN ('assets_source_domain_idx', 'assets_unindexed_search_idx')`)
  assert.equal(indexes.rowCount, 2)
  const { rows } = await client.query(`
    SELECT current_setting('server_version_num')::integer AS version,
      EXISTS (SELECT FROM pg_extension WHERE extname = 'pg_trgm') AS trgm,
      format_type(atttypid, atttypmod) AS phash,
      bit_count(B'1010'::bit(64) # B'0111'::bit(64))::integer AS distance
    FROM pg_attribute
    WHERE attrelid = 'public.assets'::regclass AND attname = 'phash' AND NOT attisdropped`)
  const [info] = rows
  assert.ok(info && info.version >= 170000, 'PostgreSQL 17 or newer with assets.phash is required')
  assert.equal(info.trgm, true)
  assert.equal(info.phash, 'bit(64)')
  assert.equal(info.distance, 3)
}

async function assertChecks(client: PoolClient) {
  await client.query('SAVEPOINT fixtures')
  await client.query(`
    INSERT INTO public.users (id, email, name) VALUES ('check', 'check@example.org', 'Check');
    INSERT INTO public.oauth_clients (id, client_id, redirect_uris)
      VALUES ('client', 'check', ARRAY['http://127.0.0.1:1234/callback']);
    INSERT INTO public.agent_grants (user_id, client_id, client_name, scopes)
      VALUES ('check', 'check', 'Check', ARRAY['glim:read']);
    INSERT INTO public.oauth_refresh_tokens (id, token, client_id, user_id, scopes, grant_id)
      SELECT 'refresh', repeat('a', 64), client_id, user_id, scopes, id FROM public.agent_grants;
    INSERT INTO public.oauth_access_tokens (id, token, client_id, user_id, scopes, grant_id)
      SELECT 'access', repeat('b', 64), client_id, user_id, scopes, id FROM public.agent_grants;
    DELETE FROM public.agent_grants WHERE user_id = 'check';
    INSERT INTO public.domains (slug, name_zh, name_en) VALUES
      ('lighting', '摄影光色', 'Photo & lighting'),
      ('ui_component', 'UI 组件', 'UI components'),
      ('art_style', '画风材质', 'Art styles & shaders'),
      ('diagram', '图解图表', 'Diagrams & charts'),
      ('web_interaction', '网页交互', 'Web & LP effects');
    INSERT INTO public.techniques (code, domain_id, name_zh, name_en)
      SELECT 'T-1', id, '逆光', 'Backlight' FROM public.domains WHERE slug = 'lighting';
    INSERT INTO public.assets (code, owner_id, media_type, phash)
      VALUES ('A-1', 'check', 'VIDEO', B'1010'::bit(64));
    INSERT INTO public.annotations (asset_id, technique_id, scope_type, start_ms, end_ms)
      SELECT a.id, t.id, 'TIME_RANGE', 10, 11 FROM public.assets a CROSS JOIN public.techniques t;
  `)
  const tokens = await client.query(`
    SELECT 1 FROM public.oauth_refresh_tokens UNION ALL SELECT 1 FROM public.oauth_access_tokens`)
  assert.equal(tokens.rowCount, 0, 'Both opaque token types must cascade on grant deletion')
  await client.query('SAVEPOINT valid_rows')
  const invalid = {
    user_invites_token_hash_check: `INSERT INTO public.user_invites (token_hash, expires_at)
      VALUES ('plaintext', now() + interval '1 hour')`,
    password_resets_token_hash_check: `INSERT INTO public.password_resets (token_hash, user_id, created_by, expires_at)
      VALUES (repeat('A', 64), 'check', 'check', now() + interval '1 hour')`,
    annotations_scope_check: 'UPDATE public.annotations SET end_ms = start_ms',
    assets_completeness_check: 'UPDATE public.assets SET completeness = 101',
    assets_archive_check: "UPDATE public.assets SET status = 'ARCHIVED', archived_at = now()",
  }
  for (const [constraint, statement] of Object.entries(invalid)) {
    await assert.rejects(client.query(statement), { code: '23514', constraint })
    await client.query('ROLLBACK TO SAVEPOINT valid_rows')
  }
  await client.query('ROLLBACK TO SAVEPOINT fixtures')
}

async function checkDown(client: PoolClient) {
  await client.query('BEGIN')
  try {
    await assertCatalog(client, true)
    await assertPostgres(client)

    // This is a destructive test. Exclude concurrent writers and refuse to erase existing data.
    const names = tables.map(name => `public."${name}"`)
    await client.query(`LOCK TABLE ${names.join(', ')} IN ACCESS EXCLUSIVE MODE NOWAIT`)
    const query = names.map(name => `SELECT 1 FROM ${name}`).join(' UNION ALL ')
    const existing = await client.query(`SELECT EXISTS (${query}) AS populated`)
    assert.equal(existing.rows[0]?.populated, false, 'Use an empty Glim test database for db:rollback-check')

    await assertChecks(client)
    await client.query(searchIndexesDown)
    const afterSearchDown = await client.query(`
      SELECT to_regclass('public.assets_source_domain_idx') IS NULL
        AND to_regclass('public.assets_unindexed_search_idx') IS NULL
        AND to_regclass('public.assets_origin_idx') IS NOT NULL
        AND (SELECT count(*) FROM drizzle.__drizzle_migrations) = 5 AS intact`)
    assert.equal(afterSearchDown.rows[0]?.intact, true)
    await client.query(assetOriginDown)
    const afterOriginDown = await client.query<{ hasColumn: boolean; hasType: boolean; count: number }>(`
      SELECT EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'public.assets'::regclass AND attname = 'origin' AND NOT attisdropped
      ) AS "hasColumn",
      EXISTS (
        SELECT 1 FROM pg_type
        WHERE typnamespace = 'public'::regnamespace AND typname = 'asset_origin'
      ) AS "hasType",
      (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS count`)
    assert.equal(afterOriginDown.rows[0]?.hasColumn, false)
    assert.equal(afterOriginDown.rows[0]?.hasType, false)
    assert.equal(afterOriginDown.rows[0]?.count, 4)
    await client.query(webDomainDown)
    const afterWebDomainDown = await client.query<{ labels: string[]; count: number }>(`
      SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels,
        (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS count
      FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typnamespace = 'public'::regnamespace AND t.typname = 'domain_slug'`)
    assert.deepEqual(afterWebDomainDown.rows[0]?.labels, [
      'camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography',
      'ui_component', 'art_style', 'diagram',
    ])
    assert.equal(afterWebDomainDown.rows[0]?.count, 3)
    await client.query(domainDown)
    const afterDomainDown = await client.query<{ labels: string[]; count: number }>(`
      SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels,
        (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS count
      FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typnamespace = 'public'::regnamespace AND t.typname = 'domain_slug'`)
    assert.deepEqual(afterDomainDown.rows[0]?.labels, [
      'camera_movement', 'lighting', 'composition', 'color', 'motion', 'editing', 'typography',
    ])
    assert.equal(afterDomainDown.rows[0]?.count, 2)
    await client.query(authDown)
    const foundation = await client.query(`
      SELECT to_regclass('public.users') IS NOT NULL AND to_regclass('public.sessions') IS NULL
        AND (SELECT count(*) FROM drizzle.__drizzle_migrations) = 1 AS intact`)
    assert.equal(foundation.rows[0]?.intact, true)
    await client.query(down)
    await assertCatalog(client, false)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
}

const db = createDb()
const pool = db.$client
try {
  await migrate(db, config)
  await migrate(db, config)
  const client = await pool.connect()
  try {
    await checkDown(client)
  } finally {
    client.release()
  }
  await migrate(db, config)
  const restored = await pool.connect()
  try {
    await assertCatalog(restored, true)
    await assertPostgres(restored)
  } finally {
    restored.release()
  }
  console.log('Glim UP → DOWN → UP passed with 30 tables and 26 enums.')
} finally {
  await pool.end()
}
