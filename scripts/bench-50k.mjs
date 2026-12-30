// Node 24. No database, browser or network work at import time.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { parseArgs } from 'node:util'

const help = `node scripts/bench-50k.mjs [--iterations 30] [--keep-schema] [--api-url ORIGIN] [--schema NAME]
Requires DATABASE_URL (PG17), installed workspace packages and their builds.
Default: create bench_50k_<random>, migrate, load, ANALYZE, run core search and drop.
--iterations N    Measured samples per profile, minimum 30, after 3 warm-ups
--keep-schema     Retain metadata and motion code. No original media or thumbnails are generated.
--api-url ORIGIN  Time authenticated GET /api/v1/search. Hamming still uses PG.
                  Point a dedicated Glim API at the same DB with connection options
                  -c search_path=NAME,public and pass that NAME via --schema.
                  A one-time MEMBER invite in NAME verifies the API is on this dataset.
--schema NAME     Fresh bench_50k_<8-32 lowercase hex digits>, never reuse an existing schema
--dry-run         Check imports, migration rewriting, profiles, permission and SLO guards offline
--help            Show usage. Browser filter feedback (<=100 ms) is measured by bench-cdp.mjs.`

// Shared CLI and statistics helpers for the three standalone entry points. Only
// print failures we construct ourselves. Driver errors can include URLs or SQL.
export class BenchError extends Error {}
export function check(ok, message) {
  if (!ok) throw new BenchError(message)
}
export function origin(raw) {
  const url = URL.parse(raw)
  check(url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password &&
    url.pathname === '/' && !url.search && !url.hash, 'Expected an HTTP(S) origin without credentials or a path')
  return url.origin
}
// Some OS resolvers do not resolve *.localhost. Keep the original Host for
// nginx, pin local development hosts to loopback and never follow redirects
// with an app cookie, bearer or presigned PUT. Buffer the complete response.
export function request(input, { method = 'GET', headers = {}, body, timeout = 30000 } = {}) {
  const url = new URL(input)
  check(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password, 'Invalid HTTP target')
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest
  const local = url.hostname.endsWith('.localhost') && url.protocol === 'http:'
  return new Promise((resolve, reject) => {
    const req = send(url, { method, signal: AbortSignal.timeout(timeout),
      ...(local && { hostname: '127.0.0.1' }),
      headers: { ...headers, host: url.host, ...(body != null && { 'content-length': Buffer.byteLength(body) }) },
    }, async response => {
      try {
        const chunks = []
        for await (const chunk of response) chunks.push(chunk)
        const status = response.statusCode
        const text = Buffer.concat(chunks).toString('utf8')
        resolve({ status, ok: status >= 200 && status < 300, headers: response.headers, json: () => JSON.parse(text) })
      } catch (error) { reject(error) }
    })
    req.on('error', reject)
    req.end(body)
  })
}
export function cookies(res) {
  return (res.headers['set-cookie'] ?? []).map(s => s.split(';')[0]).join('; ')
}
export async function cli(usage, strings, flags, run) {
  let values
  try {
    const options = Object.fromEntries(strings.map(key => [key, { type: 'string' }]))
    for (const key of [...flags, 'dry-run', 'help']) options[key] = { type: 'boolean' }
    values = parseArgs({ options }).values
  } catch {
    console.error('Invalid arguments. See --help.')
    process.exitCode = 1
    return
  }
  if (values.help) return console.log(usage)
  try {
    await run(values)
  } catch (error) {
    const code = error.cause?.code ?? error.code
    const hint = /^[A-Z0-9_]{3,40}$/.test(code) ? ' (' + code + ')' : ''
    console.error(error instanceof BenchError ? error.message : 'Benchmark failed' + hint)
    process.exitCode = 1
  }
}

// Nearest rank. Round for presentation only, never before an SLO comparison.
export function latency(ms) {
  check(ms.length && ms.every(x => Number.isFinite(x) && x >= 0), 'Missing or invalid timing samples')
  const sorted = [...ms].sort((a, b) => a - b)
  const p = q => sorted[Math.ceil(sorted.length * q / 100) - 1]
  return { samples: ms.length, p50: p(50), p95: p(95), p99: p(99) }
}
export function report(data, columns, rows) {
  console.log(JSON.stringify(data, null, 2))
  const line = cells => '| ' + cells.join(' | ') + ' |'
  console.log(['', line(columns), line(columns.map(() => '---')), ...rows.map(line)].join('\n'))
  if (data.failures.length) process.exitCode = 1
}

const zh = '镜头慢慢靠近'
const en = 'slow dolly parallax'
const taxonomy = [
  ['camera_movement', '运镜', 'Camera movement', [
    ['慢推', 'Dolly', zh, en], ['侧移', 'Truck', '横着跟拍', 'lateral tracking'],
    ['环绕', 'Orbit', '绕着人转', 'circle around'], ['俯冲', 'Dive', '从天上冲下来', 'swoop down'],
    ['后拉', 'Pullback', '越拍越远', 'dolly out'], ['升降', 'Crane', '从脚边升起来', 'boom up']]],
  ['lighting', '打光', 'Lighting', [
    ['轮廓光', 'Rim', '边上亮一圈', 'edge light'], ['背光', 'Backlight', '背后透出光', 'lit from behind'],
    ['柔光', 'Diffusion', '影子淡一点', 'soft light'], ['侧光', 'Sidelight', '只照半张脸', 'split light'],
    ['顶光', 'Overhead', '从头顶照下来', 'top light'], ['反射光', 'Bounce', '用墙面补光', 'reflected fill']]],
  ['composition', '构图', 'Composition', [
    ['对称', 'Symmetry', '左右一样齐', 'mirror balance'], ['引导线', 'Leading lines', '顺着路看过去', 'eye path'],
    ['框景', 'Framing', '隔着窗户拍', 'frame within frame'], ['留白', 'Negative space', '旁边空一点', 'breathing room'],
    ['三分', 'Thirds', '人放在画面偏左', 'off center'], ['对角', 'Diagonal', '从左下排到右上', 'slanted lines']]],
  ['color', '色彩', 'Color', [
    ['互补', 'Complement', '两种颜色撞一起', 'opposite hues'], ['冷暖', 'Contrast', '蓝影子暖阳光', 'warm cool split'],
    ['单色', 'Monochrome', '只留一种颜色', 'single hue'], ['渐变', 'Gradient', '颜色一点点过渡', 'color ramp'],
    ['双色', 'Duotone', '只用两种色', 'two inks'], ['低饱和', 'Muted', '颜色灰一点', 'washed out']]],
  ['motion', '动效', 'Motion', [
    ['回弹', 'Spring', '轻轻弹一下', 'soft bounce'], ['淡入', 'Fade', '慢慢显出来', 'fade up'],
    ['位移', 'Slide', '从边上滑进来', 'move in'], ['缩放', 'Scale', '点一下变大', 'grow on tap'],
    ['旋转', 'Spin', '转一圈停下', 'turn around'], ['跟随', 'Follow', '跟着鼠标走', 'cursor trail']]],
  ['editing', '剪辑', 'Editing', [
    ['卡点', 'Beat', '跟着节奏切', 'cut on beat'], ['叠化', 'Dissolve', '两个画面叠着换', 'cross fade'],
    ['跳切', 'Jump cut', '中间跳过去', 'skip ahead'], ['匹配剪辑', 'Match cut', '按相同形状接上', 'shape match'],
    ['硬切', 'Cut', '直接换画面', 'straight cut'], ['变速', 'Retime', '先快再慢', 'speed ramp']]],
  ['typography', '排版', 'Typography', [
    ['字距', 'Tracking', '字挨得紧', 'letter spacing'], ['行距', 'Leading', '两行离远点', 'line height'],
    ['字重', 'Weight', '标题粗一点', 'bold type'], ['层级', 'Hierarchy', '一眼看清主次', 'type scale'],
    ['对齐', 'Alignment', '左边排整齐', 'flush left'], ['网格', 'Grid', '按列排版', 'column layout']]],
]

function vocabulary(formatSearchTokens) {
  return taxonomy.flatMap(([slug, domain_zh, domain_en, terms], i) =>
    terms.map(([name, english, alias, synonym], j) => ({
      slug, domain_zh, domain_en, code: 'T-' + (6 * i + j + 1),
      name, english, alias, synonym, tokens: formatSearchTokens([name, english, alias, synonym]),
    })))
}

async function migrations(schema) {
  check(/^bench_50k_[0-9a-f]{8,32}$/.test(schema), 'Invalid isolated schema name')
  const folder = new URL('../packages/db/drizzle/', import.meta.url)
  const journal = JSON.parse(await readFile(new URL('meta/_journal.json', folder), 'utf8'))
  return Promise.all(journal.entries.map(async ({ tag }) => {
    const file = new URL(tag + '.sql', folder)
    const ddl = (await readFile(file, 'utf8')).replaceAll('"public".', `"${schema}".`)
      .replace('IF NOT EXISTS pg_trgm;', `IF NOT EXISTS pg_trgm WITH SCHEMA "${schema}";`)
    check(!/\bpublic"?\s*\./i.test(ddl), 'Unexpected public schema reference in migration')
    return ddl
  }))
}

// The 20 owners never include the measuring reader. Use set-based inserts so
// that the database never has to parse 130k individual statements or UUIDs.
async function load(client, terms) {
  const start = performance.now()
  await client.query(`
    INSERT INTO users(id,email,name)
      SELECT 'owner-'||n, 'owner-'||n||'@example.org', 'Creator '||n FROM generate_series(1,20) n;
    INSERT INTO users(id,email,name) VALUES ('reader','reader@example.org','Reader');
    INSERT INTO spaces(slug,name,type,embargo_until)
      VALUES ('sealed','Sealed','PROJECT_SPACE',now()+interval '1 year')`)
  const words = `jsonb_to_recordset($1) AS w(slug text, domain_zh text, domain_en text, code text,
    name text, english text, alias text, synonym text, tokens text)`
  const params = [JSON.stringify(terms)]
  await client.query(`INSERT INTO domains(slug,name_zh,name_en)
    SELECT DISTINCT slug::domain_slug,domain_zh,domain_en FROM ${words}`, params)
  const { rows } = await client.query(`INSERT INTO techniques
    (code,domain_id,name_zh,name_en,aliases_zh,aliases_en,search_tokens,search_vector)
    SELECT w.code,d.id,w.name,w.english,ARRAY[w.alias],ARRAY[w.synonym],w.tokens,to_tsvector('simple',w.tokens)
    FROM ${words} JOIN domains d ON d.slug=w.slug::domain_slug RETURNING code,id`, params)
  const ids = Object.fromEntries(rows.map(row => [row.code, row.id]))
  const motion = `import React from 'react'
    import { motion } from 'motion/react'
    export default function Preview() {
      return <motion.div animate={{x: [0,100,0]}} transition={{duration: 1.2, repeat: Infinity}}
        style={{width:48,height:48,background:'coral',borderRadius:24}} />
    }`
  await client.query(`
    WITH source AS MATERIALIZED (
      SELECT n, md5('glim-'||n) AS h, t.name_zh AS cn, t.name_en AS en, t.search_tokens AS terms,
        CASE WHEN d.slug='motion' THEN 'UI_MOTION'
             WHEN d.slug IN ('camera_movement','editing') OR n%5<2 THEN 'VIDEO' ELSE 'IMAGE' END AS media
      FROM generate_series(1,50000) n
      JOIN techniques t ON t.code='T-'||(1+(n-1)%42)
      JOIN domains d ON d.id=t.domain_id
    ), enriched AS (
      SELECT *, (ARRAY['雨巷','雪峰','海岸','霓虹','沙丘','街角','浓雾','庭院'])[1+get_byte(decode(h,'hex'),0)%8] AS scene,
        (ARRAY['portrait','city','sky','dance','forest','ocean','travel','product'])[1+get_byte(decode(h,'hex'),1)%8] AS theme,
        (ARRAY['片头','分镜','海报','转场','片尾','交互'])[1+get_byte(decode(h,'hex'),3)%6] AS usage_tag,
        (ARRAY['noir','soft','pastel','vivid','minimal','warm','grain'])[1+(n/9)%7] AS style_tag
      FROM source
    ), docs AS (
      SELECT *, concat_ws(' ',scene,theme,terms,usage_tag,style_tag,left(h,12),n) AS tokens
      FROM enriched
    )
    INSERT INTO assets(code,owner_id,space_type,space_id,license_type,media_type,title,why_saved,status,
      archived_at,archive_reason,process_state,phash,width,height,motion_kind,motion_code,dominant_colors,
      use_tags,style_tags,completeness,citation_count,search_tokens,search_vector,created_at)
    SELECT 'A-'||n, 'owner-'||(1+n%20),
      (CASE WHEN n BETWEEN 45001 AND 48000 THEN 'PERSONAL_DRAFT'
            WHEN n BETWEEN 48001 AND 49000 THEN 'PROJECT_SPACE' ELSE 'TEAM_PUBLIC' END)::space_type,
      CASE WHEN n BETWEEN 48001 AND 49000 THEN (SELECT id FROM spaces WHERE slug='sealed') END,
      (CASE WHEN n BETWEEN 42001 AND 45000 THEN 'CONFIDENTIAL'
        ELSE (ARRAY['COMMERCIAL','INTERNAL_ORIGINAL','EXTERNAL_INSPIRATION'])[1+get_byte(decode(h,'hex'),2)%3] END)::license_type,
      media::media_type, concat_ws(' ',scene,cn,theme,en,left(h,12),n),
      concat('在',usage_tag,'中试试',cn,' · ',style_tag,' ',theme,' study ',right(h,12)),
      (CASE WHEN n>49000 THEN 'ARCHIVED' ELSE 'ACTIVE' END)::asset_status,
      CASE WHEN n>49000 THEN now() END, CASE WHEN n>49000 THEN 'Retired' END, 'READY',
      CASE WHEN n IN (1,45001,48001,49001) THEN 0::bit(64)
           WHEN n=2 THEN 1023::bit(64) WHEN n=3 THEN 2047::bit(64)
           ELSE ('x'||left(h,16))::bit(64) END,
      1200, (ARRAY[675,800,900,1200,1500])[1+n%5],
      CASE WHEN media='UI_MOTION' THEN 'CODE'::motion_entry_kind END,
      CASE WHEN media='UI_MOTION' THEN $1::text END, ARRAY['#'||right(h,6)],
      ARRAY[usage_tag,theme,CASE WHEN n>45000 THEN 'hidden-only' ELSE 'batch-'||substr(h,13,5) END],
      ARRAY[style_tag,scene,substr(h,18,6)], (n*31)%101, (n*7919)%2003, tokens,
      to_tsvector('simple',tokens),now() - ((n*137)%50021)*interval '10 minutes'
    FROM docs`, [motion])

  await client.query(`
    INSERT INTO annotations(asset_id,technique_id,state,created_by,confidence)
    SELECT a.id,t.id,CASE WHEN n<=50000 THEN 'CONFIRMED' ELSE 'AI' END::annotation_state,
      CASE WHEN n<=50000 THEN a.owner_id END, CASE WHEN n>50000 THEN 0.5+(n%50)/100.0 END
    FROM generate_series(1,80000) n
    JOIN assets a ON a.code='A-'||(1+(n-1)%50000)
    JOIN techniques t ON t.code='T-'||(1+((n-1)%50000 + CASE WHEN n>50000 THEN 1+(n/42)%41 ELSE 0 END)%42)`)
  const loadMs = performance.now() - start
  const tables = await client.query(`SELECT string_agg(format('%I.%I',schemaname,tablename),',') AS names
    FROM pg_tables WHERE schemaname=current_schema()`)
  await client.query('ANALYZE ' + tables.rows[0].names)
  return { ids, loadMs }
}

async function inSchema(pool, schema, keep, run) {
  // No IF NOT EXISTS. Never adopt or drop a schema we failed to create.
  await pool.query(`CREATE SCHEMA "${schema}"`)
  try {
    return await run()
  } finally {
    if (!keep) await pool.query(`DROP SCHEMA "${schema}" CASCADE`)
  }
}

async function prepare(pool, schema, ddl, terms, signal) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: [config] } = await client.query(`SELECT current_schema() AS name, current_setting('server_version_num')::int AS version`)
    check(config.name === schema && config.version >= 170000 && config.version < 180000, 'Expected PG17 and isolated search_path')
    // Allow the preinstalled public pg_trgm operator class in DDL. After
    // migration, remove all fallback schemas for every bulk write.
    for (const statement of ddl) await client.query(statement)
    signal.throwIfAborted()
    await client.query(`SET LOCAL search_path TO "${schema}"`)
    const fixture = await load(client, terms)
    await client.query('COMMIT')
    return { ...fixture, schema }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function verifyFixture(pool) {
  const { rows: [facts] } = await pool.query(`
    SELECT count(*)::int AS assets, count(DISTINCT title)::int AS titles,
      count(DISTINCT phash)::int AS hashes, count(search_vector)::int AS vectors,
      count(*) FILTER (WHERE status='ACTIVE' AND space_type='TEAM_PUBLIC' AND license_type<>'CONFIDENTIAL')::int AS team,
      count(*) FILTER (WHERE license_type='CONFIDENTIAL')::int AS confidential,
      count(*) FILTER (WHERE space_type='PERSONAL_DRAFT')::int AS drafts,
      count(DISTINCT owner_id) FILTER (WHERE space_type='PERSONAL_DRAFT')::int AS owners,
      count(*) FILTER (WHERE space_type='PROJECT_SPACE' AND space_id IN
        (SELECT id FROM spaces WHERE embargo_until>now()))::int AS embargoed,
      count(*) FILTER (WHERE status='ARCHIVED')::int AS archived,
      (SELECT count(*)::int FROM annotations WHERE state='CONFIRMED') AS confirmed,
      (SELECT count(*)::int FROM annotations WHERE state='AI') AS ai,
      (SELECT count(*)::int FROM domains) AS domains,
      (SELECT count(*)::int FROM techniques WHERE status='ACTIVE' AND search_vector IS NOT NULL) AS techniques
    FROM assets`)
  const expected = { assets: 50000, titles: 50000, vectors: 50000, team: 42000, confidential: 3000,
    drafts: 3000, owners: 20, embargoed: 1000, archived: 1000, confirmed: 50000, ai: 30000, domains: 7, techniques: 42 }
  check(facts.hashes >= 49997 && Object.entries(expected).every(([k, v]) => facts[k] === v), 'Fixture distribution mismatch')
  return facts
}

// Authentication doubles as proof of isolation. An unrelated API cannot consume
// the random invite, and we verify the resulting user in this schema before timing.
async function httpSearch(pool, base, schema) {
  const token = randomBytes(32).toString('base64url')
  const email = randomBytes(12).toString('hex') + '@example.org'
  const hash = createHash('sha256').update(token).digest('hex')
  await pool.query(`INSERT INTO "${schema}".user_invites(token_hash,role,invited_email,expires_at)
    VALUES ($1,'MEMBER',$2,now()+interval '5 minutes')`, [hash, email])
  const auth = await request(base + '/api/v1/auth/accept-invite', {
    method: 'POST', timeout: 15000,
    headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: randomBytes(32).toString('base64url'), token, name: 'Benchmark reader' }),
  })
  check(auth.ok, 'Benchmark invite failed (HTTP ' + auth.status + '). Check the dedicated API search_path.')
  const user = auth.json()
  const cookie = cookies(auth)
  const proof = await pool.query(`SELECT 1 FROM "${schema}".user_invites WHERE token_hash=$1 AND accepted_user_id=$2`, [hash, user.id])
  check(cookie && proof.rowCount === 1, 'API is not using the benchmark schema')
  return async params => {
    const url = new URL('/api/v1/search', base)
    for (const [k, value] of Object.entries(params)) {
      for (const v of [value].flat()) url.searchParams.append(k, v)
    }
    const res = await request(url, { headers: { cookie } })
    check(res.ok, 'HTTP search failed (' + res.status + ')')
    return res.json()
  }
}

function profiles(ids) {
  return [
    ['Chinese alias', { query: zh }, 150],
    ['English phrase', { query: en }, 150],
    ['Combined', { mediaType: 'VIDEO', domains: ['camera_movement'], techniqueIds: [ids['T-1']],
      excludeTechniqueIds: [ids['T-2']], sort: 'citations' }, 150],
    ['Routine', { mediaType: 'IMAGE', licenseType: 'COMMERCIAL', sort: 'newest' }, 300],
    ['Hamming ≤10', null, 150],
  ]
}

function verifyPage(page, allowed, params) {
  check(Array.isArray(page.items), 'Missing search items')
  for (const item of page.items) {
    check(allowed.has(item.id) && item.status === 'ACTIVE' && item.spaceType === 'TEAM_PUBLIC',
      'Permission leak or row outside benchmark dataset')
    if (params?.mediaType) check(item.mediaType === params.mediaType, 'Unexpected media type')
    if (params?.licenseType) check(item.licenseType === params.licenseType, 'Unexpected license')
  }
}

const reader = { type: 'web', status: 'ACTIVE', role: 'MEMBER', userId: 'reader', projectSpaceIds: [] }
async function hamming(db, { assets, buildReadableAssetsWhere, sql, and }) {
  const items = await db.select({ id: assets.id, code: assets.code, status: assets.status, spaceType: assets.spaceType })
    .from(assets).where(and(buildReadableAssetsWhere(reader),
      sql`bit_count(${assets.phash} # ${'0'.repeat(64)}::bit(64)) <= 10`))
  return { items }
}

async function benchmark(db, api, fixture, iterations, libs, signal) {
  const { ids, loadMs } = fixture
  const pool = db.$client
  const dataset = await verifyFixture(pool)
  const allowed = new Set((await pool.query(`SELECT id FROM assets WHERE substring(code FROM 3)::int<=45000`))
    .rows.map(row => row.id))
  const search = api ? await httpSearch(pool, api, fixture.schema) : params => libs.searchAssets(db, reader, params)
  const catalog = await search({ limit: 36 })
  verifyPage(catalog, allowed, {})
  check(catalog.totalCount === 45000 && catalog.items.length === 36, 'Unexpected accessible catalog count')
  const hidden = await search({ useTags: ['hidden-only'] })
  verifyPage(hidden, allowed, {})
  check(hidden.totalCount === 0 && !hidden.items.length, 'Unauthorized result or count leak')

  const failures = loadMs >= 15000 ? ['Bulk load >= 15 seconds'] : []
  const results = []
  for (const [name, params, budget] of profiles(ids)) {
    const samples = []
    let hits
    for (let i = -3; i < iterations; i++) {
      signal.throwIfAborted()
      const start = performance.now()
      const page = await (params ? search({ ...params, limit: 36 }) : hamming(db, libs))
      if (i >= 0) samples.push(performance.now() - start)
      verifyPage(page, allowed, params)
      hits = page.totalCount ?? page.items.length
      check(hits > 0 && page.items.length > 0, name + ' returned no matches')
      if (params?.query) check(page.matchedTechniques.some(t => t.id === ids['T-1']), 'Bilingual alias missed T-1')
      if (!params) {
        const codes = new Set(page.items.map(item => item.code))
        check(codes.has('A-1') && codes.has('A-2') && !codes.has('A-3'), 'Incorrect pHash threshold')
      }
    }
    const timing = latency(samples)
    if (timing.p95 > budget) failures.push(name + ' P95 > ' + budget + ' ms')
    results.push({ name, hits, ...timing, budget })
  }
  report({ mode: api ? 'HTTP + PG' : 'core + PG', dataset, loadMs, unauthorized: 0, results, failures,
    filterFeedback: 'Measured at the browser in bench-cdp.mjs (<=100 ms)' },
  ['Profile', 'Matches', 'P50 ms', 'P95 ms', 'P99 ms', 'P95 limit ms'],
  results.map(r => [r.name, r.hits, r.p50.toFixed(2), r.p95.toFixed(2), r.p99.toFixed(2), r.budget]))
}

async function main(args) {
  const iterations = Number(args.iterations ?? 30)
  check(Number.isSafeInteger(iterations) && iterations >= 30, 'Expected --iterations >= 30')
  const schema = args.schema ?? 'bench_50k_' + randomBytes(8).toString('hex')
  const api = args['api-url'] === undefined ? null : origin(args['api-url'])
  const ddl = await migrations(schema)
  const dbLib = await import('@glim/db')
  const searchLib = await import('@glim/core/search')
  const policy = await import('@glim/core/policy')
  const orm = await import('drizzle-orm')
  const libs = { assets: dbLib.assets, searchAssets: searchLib.searchAssets,
    buildReadableAssetsWhere: policy.buildReadableAssetsWhere, sql: orm.sql, and: orm.and }
  const terms = vocabulary(searchLib.formatSearchTokens)
  if (args['dry-run']) {
    assert.equal(new Set(terms.map(row => row.slug)).size, 7)
    assert.equal(new Set(terms.map(row => row.code)).size, 42)
    // Index-only migrations can use unqualified names resolved via the isolated search_path.
    assert.ok(ddl[0].includes('"' + schema + '".'))
    assert.ok(ddl.every(sql => sql.trim() && !/\bpublic"?\s*\./i.test(sql)))
    // Exercise real Drizzle compilation with an in-memory transport.
    const sql = []
    const db = dbLib.createDb({ query: async query => { sql.push(query.text); return { rows: [] } } })
    const ids = { 'T-1': randomBytes(16).toString('hex'), 'T-2': randomBytes(16).toString('hex') }
    for (const [, params] of profiles(ids)) {
      if (params) await libs.searchAssets(db, reader, params)
      else await hamming(db, libs)
    }
    assert.ok(sql.some(q => q.includes('similarity(')))
    assert.match(sql.at(-1), /bit_count\(.*::bit\(64\)\) <= 10/)
    assert.ok(sql.filter(q => q.includes('FROM "assets"') || q.includes('from "assets"')).length >= 9)
    assert.ok(sql.at(-1).includes('PERSONAL_DRAFT'))
    const commands = []
    const pool = { query: async q => commands.push(q) }
    const fail = async () => { throw new Error('simulated interruption') }
    await assert.rejects(inSchema(pool, schema, false, fail))
    assert.equal(commands.pop(), `DROP SCHEMA "${schema}" CASCADE`)
    await assert.rejects(inSchema(pool, schema, true, fail))
    assert.ok(commands.every(q => q.startsWith('CREATE SCHEMA')))
    assert.equal(latency(Array.from({ length: 100 }, (_, i) => 100 - i)).p95, 95)
    assert.throws(() => verifyPage({ items: [{ id: 'hidden' }] }, new Set(), {}), BenchError)
    await assert.rejects(migrations('public'), BenchError)
    return console.log('Offline checks passed: migrations, 42 techniques, real SQL generation, permission and cleanup guards.')
  }

  const url = URL.parse(process.env.DATABASE_URL)
  check(url && ['postgresql:', 'postgres:'].includes(url.protocol), 'Set DATABASE_URL to a PG17 URL')
  url.searchParams.set('options', '-c search_path=' + schema + ',public')
  const db = dbLib.createDb(url.href)
  const pool = db.$client
  const stop = new AbortController()
  const interrupt = () => stop.abort(new BenchError('Interrupted'))
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  try {
    await inSchema(pool, schema, args['keep-schema'], async () => {
      console.error('Isolated schema ' + schema + (args['keep-schema'] ? ' (retained)' : ' (temporary)'))
      const fixture = await prepare(pool, schema, ddl, terms, stop.signal)
      stop.signal.throwIfAborted()
      await benchmark(db, api, fixture, iterations, libs, stop.signal)
    })
  } finally {
    await pool.end()
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
}

if (import.meta.main) await cli(help, ['iterations', 'api-url', 'schema'], ['keep-schema'], main)
