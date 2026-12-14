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
const authDown = await readFile(new URL('../drizzle/0001_wave1_auth.down.sql', import.meta.url), 'utf8')
const down = await readFile(new URL('../drizzle/0000_wave0_foundation.down.sql', import.meta.url), 'utf8')
const objects: unknown[] = Object.values(schema)
const tables = objects.flatMap(value => is(value, PgTable) ? [getTableName(value)] : []).sort()
const enums = objects.flatMap(value => isPgEnum(value) ? [value.enumName] : []).sort()
assert.equal(tables.length, 30)
assert.equal(enums.length, 25)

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
    INSERT INTO public.domains (slug, name_zh, name_en) VALUES ('lighting', '灯光', 'Lighting');
    INSERT INTO public.techniques (code, domain_id, name_zh, name_en)
      SELECT 'T-1', id, '逆光', 'Backlight' FROM public.domains;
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
  console.log('Glim UP → DOWN → UP passed with 30 tables and 25 enums.')
} finally {
  await pool.end()
}
