import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { BenchError, check, cli, cookies, latency, origin, report, request } from './bench-50k.mjs'

const help = `node scripts/bench-concurrency.mjs [--cookie COOKIE | --email EMAIL --password PASSWORD]
  --app-origin ORIGIN  http://glim.localhost:8080
  --mcp-token TOKEN    Split each 50-request wave into 25 API + 25 MCP search_assets
  --docker-stats       Sample CPU and memory, verify Docker OOM and exit events
                       for COMPOSE_PROJECT_NAME (default glim) on the local daemon
  --dry-run            Offline transport, timing and gate checks, no uploads or Docker
  --help               Show usage
Also accepts GLIM_COOKIE, GLIM_EMAIL, GLIM_PASSWORD, GLIM_MCP_TOKEN.
Run on an isolated 4-vCPU stack with an active worker. Requires local ffmpeg.
Creates four PERSONAL_DRAFT MP4 assets that remain on the target. Search waves
run for 10 s, then drain. Allow up to 60 s more for clip previews. P99 <=1500 ms.
Without --docker-stats only client-observable failures can be checked.`
const width = 50
const durationMs = 10000
const videos = 4
const workerRequire = createRequire(new URL('../apps/worker/package.json', import.meta.url))
const jsonHeaders = { 'content-type': 'application/json' }

async function signIn(base, args) {
  const cookie = args.cookie ?? process.env.GLIM_COOKIE
  if (cookie) return cookie
  const email = args.email ?? process.env.GLIM_EMAIL
  const password = args.password ?? process.env.GLIM_PASSWORD
  check(email && password, 'Supply --cookie or --email and --password')
  const res = await request(base + '/api/v1/auth/sign-in', {
    method: 'POST', headers: { ...jsonHeaders, origin: base }, body: JSON.stringify({ email, password }),
  })
  check(res.ok && cookies(res), 'Sign-in failed (HTTP ' + res.status + ')')
  return cookies(res)
}

// Render locally before timing. No filesystem, URLs, inherited secrets, shell,
// or encoder activity on the load generator during search measurements.
async function video(index) {
  const { execa } = workerRequire('execa')
  const child = execa('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-filter_threads', '2',
    '-protocol_whitelist', 'file', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24',
    '-vf', 'hue=h=' + (index * 57), '-t', '8', '-an', '-pix_fmt', 'yuv420p',
    '-c:v', 'mpeg4', '-q:v', '6', '-g', '192', '-threads', '2', '-movflags', '+frag_keyframe+empty_moov+default_base_moof',
    '-f', 'mp4', 'pipe:1',
  ], { stdin: 'ignore', encoding: 'buffer', maxBuffer: 64 * 1024 ** 2, detached: true,
    extendEnv: false, env: { PATH: process.env.PATH, LC_ALL: 'C' }, killSignal: 'SIGKILL', timeout: 60000 })
  const timer = setTimeout(() => {
    if (child.pid) try { process.kill(-child.pid, 'SIGKILL') } catch { /* already stopped */ }
  }, 60000).unref()
  try {
    const { stdout } = await child
    const bytes = Buffer.from(stdout)
    check(bytes.toString('ascii', 4, 8) === 'ftyp', 'ffmpeg did not emit an MP4')
    return bytes
  } catch {
    throw new BenchError('MP4 generation failed. Check ffmpeg with lavfi and MPEG-4 encoding on PATH.')
  } finally {
    clearTimeout(timer)
  }
}

function putTarget(base, cookie, session) {
  const url = new URL(session.uploadUrl, base)
  const local = url.origin === base
  check(session.method === 'PUT' && (local || url.protocol === 'https:'), 'Invalid upload target')
  check(!local || url.pathname === '/api/v1/uploads/' + session.sessionId + '/binary', 'Unexpected local PUT path')
  const headers = new Headers(session.headers)
  headers.delete('cookie')
  headers.delete('authorization')
  if (local) {
    headers.set('origin', base)
    headers.set('cookie', cookie)
  }
  return { url, headers: Object.fromEntries(headers) }
}

async function upload({ base, cookie, send }, bytes, index) {
  const title = 'Glim transcode benchmark ' + randomUUID()
  const post = async (path, data) => {
    const res = await send(base + '/api/v1/uploads/' + path, { method: 'POST',
      headers: { ...jsonHeaders, origin: base, cookie }, body: JSON.stringify(data) })
    check(res.ok, 'Upload ' + (path === 'init' ? 'init' : 'completion') + ' failed (HTTP ' + res.status + ')')
    return res.json()
  }
  const session = await post('init', { fileName: 'benchmark-' + index + '.mp4', mediaType: 'VIDEO',
    mimeType: 'video/mp4', sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
  check(/^[0-9a-f-]{36}$/i.test(session.sessionId), 'Invalid upload session')
  const { url, headers } = putTarget(base, cookie, session)
  const put = await send(url, { method: 'PUT', headers, body: bytes })
  check(put.ok, 'Upload PUT failed (HTTP ' + put.status + ')')
  const { asset } = await post(session.sessionId + '/complete', { sessionId: session.sessionId, title,
    spaceType: 'PERSONAL_DRAFT', licenseType: 'INTERNAL_ORIGINAL', whySaved: 'Wave 3 concurrency benchmark' })
  check(asset?.processState === 'PENDING' && asset.mediaType === 'VIDEO' && asset.spaceType === 'PERSONAL_DRAFT' &&
    /^[0-9a-f-]{36}$/i.test(asset.id), 'Expected a queued draft video')
  return asset.id
}

// READY proves ffmpeg/sharp completed the basic stage. A protected clip_preview
// proves that the second worker job also transcoded this very upload.
async function observeVideo({ base, cookie, send }, id, start) {
  const elapsed = () => performance.now() - start
  const result = { id, queuedMs: elapsed(), readyMs: null, clipMs: null }
  while (elapsed() < durationMs + 60000) {
    await sleep(500)
    const state = await send(base + '/api/v1/assets/' + id, { headers: { cookie } })
    check(state.ok, 'Video state read failed (HTTP ' + state.status + ')')
    const { asset } = state.json()
    check(asset?.id === id && asset.processState !== 'FAILED', 'Worker failed to process video')
    if (asset.processState !== 'READY') continue
    result.readyMs ??= elapsed()
    const clip = await send(base + '/media/' + id + '/clip_preview/1', { method: 'HEAD', headers: { cookie } })
    if (clip.status === 404) continue // not yet published
    check(clip.ok && clip.headers['content-type']?.startsWith('video/mp4'), 'Clip preview read failed (HTTP ' + clip.status + ')')
    result.clipMs = elapsed()
    return result
  }
  throw new BenchError('Timed out waiting for worker clip preview')
}

const queries = ['镜头慢慢靠近', 'slow dolly parallax', '侧光', 'spring', 'gradient']
function searchRequest({ base, cookie, token }, channel, id) {
  const query = queries[Math.floor(id / 2) % queries.length]
  if (channel === 'api') {
    const params = new URLSearchParams({ query, limit: '24' })
    return [base + '/api/v1/search?' + params, { headers: { cookie }, timeout: 15000 }]
  }
  return [base + '/mcp', { method: 'POST', timeout: 15000,
    headers: { ...jsonHeaders, accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token },
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call',
      params: { name: 'search_assets', arguments: { query, limit: 24 } } }),
  }]
}

function validSearch(channel, res, id) {
  try {
    const data = res.json()
    if (channel === 'api') return Array.isArray(data.items) && Number.isInteger(data.totalCount)
    return data.id === id && !data.error && !data.result?.isError && Array.isArray(data.result?.structuredContent?.items)
  } catch { return false }
}

function counters() {
  return { '2xx': 0, '4xx': 0, '5xx': 0, other: 0, network: 0, resets: 0, invalid: 0, timings: [] }
}

async function search(ctx, channel, id, stats) {
  const start = performance.now()
  try {
    const res = await ctx.send(...searchRequest(ctx, channel, id))
    const key = Math.floor(res.status / 100) + 'xx'
    stats[['2xx', '4xx', '5xx'].includes(key) ? key : 'other']++
    if (res.ok && !validSearch(channel, res, id)) stats.invalid++
  } catch (error) {
    stats.network++
    if (['ECONNRESET', 'EPIPE', 'ECONNABORTED'].includes(error.code)) stats.resets++
  } finally {
    stats.timings.push(performance.now() - start)
  }
}

function summarize({ timings, ...counts }) {
  return { ...counts, ...latency(timings) }
}

async function waves(ctx, start, windowMs = durationMs) {
  const channels = ctx.token ? ['api', 'mcp'] : ['api']
  const counts = Object.fromEntries(channels.map(c => [c, counters()]))
  let inFlight = 0
  let peak = 0
  let batches = 0
  do {
    const offset = batches++ * width
    await Promise.all(Array.from({ length: width }, async (_, lane) => {
      const channel = channels[lane % channels.length]
      peak = Math.max(peak, ++inFlight)
      try { await search(ctx, channel, offset + lane, counts[channel]) } finally { inFlight-- }
    }))
  } while (performance.now() - start < windowMs)
  return { batches, peak, elapsedWithDrainMs: performance.now() - start,
    channels: Object.fromEntries(channels.map(c => [c, summarize(counts[c])])) }
}

const execute = promisify(execFile)
async function docker(...args) {
  const { stdout } = await execute('docker', args, { timeout: 15000, maxBuffer: 1024 * 1024 })
  return stdout.trim().split('\n').filter(Boolean)
}

async function dockerMonitor() {
  const project = process.env.COMPOSE_PROJECT_NAME || 'glim'
  const filter = 'label=com.docker.compose.project=' + project
  const ids = await docker('ps', '--filter', filter, '--format', '{{.ID}}')
  check(ids.length > 0, 'No running containers in the requested Compose project')
  const cpus = Number((await docker('info', '--format', '{{.NCPU}}'))[0])
  const since = new Date().toISOString()
  return {
    async sample() {
      await sleep(durationMs / 2)
      const lines = await docker('stats', '--no-stream', '--format', '{{json .}}', ...ids)
      check(lines.length === ids.length, 'Incomplete Docker stats')
      return lines.map(line => {
        const row = JSON.parse(line)
        return { container: row.Name, cpu: row.CPUPerc, memory: row.MemUsage }
      })
    },
    async finish(stats) {
      const events = await docker('events', '--since', since, '--until', new Date().toISOString(),
        '--filter', 'type=container', '--filter', filter, '--filter', 'event=oom', '--filter', 'event=die',
        '--filter', 'event=restart', '--format', '{{.Action}}')
      return { cpus, stats, oom: events.filter(e => e === 'oom').length, exitsOrRestarts: events.filter(e => e !== 'oom').length }
    },
  }
}

function failuresFor(load, jobs, containers) {
  const failures = []
  if (load.peak !== width || !load.batches) failures.push('Missing full 50-request wave')
  for (const [name, row] of Object.entries(load.channels)) {
    if (!row.samples || row['2xx'] !== row.samples || row.invalid || row.network || row.resets)
      failures.push(name + ' unsuccessful search, transport or protocol error')
    if (row.p99 > 1500) failures.push(name + ' P99 > 1500 ms')
  }
  if (jobs.length !== videos || jobs.some(j => j.error || !j.clipMs)) failures.push('Incomplete upload or transcode')
  if (!jobs.some(j => j.readyMs != null && j.readyMs <= durationMs)) failures.push('No worker completion observed during search')
  if (containers?.oom || containers?.exitsOrRestarts) failures.push('Container OOM, exit or restart')
  if (containers?.error) failures.push('Docker monitoring failed')
  return failures
}

async function run(ctx, clips, monitor) {
  const start = performance.now()
  const sample = monitor?.sample().catch(() => null)
  const background = clips.map(async (bytes, i) => {
    let id
    try {
      if (i) await sleep(i * 2000)
      id = await upload(ctx, bytes, i)
      return await observeVideo(ctx, id, start)
    } catch (error) {
      return { id, error: error instanceof BenchError ? error.message : 'Upload or worker transport failure' }
    }
  })
  const [load, jobs, stats] = await Promise.all([waves(ctx, start), Promise.all(background), sample])
  let containers = null
  if (monitor) containers = stats ? await monitor.finish(stats).catch(() => ({ error: true })) : { error: true }
  const failures = failuresFor(load, jobs, containers)
  report({ targetVcpus: 4, durationMs, ...load, jobs, containers,
    oomMonitoring: monitor ? 'Docker events' : 'Client-visible failures only', failures },
  ['Search', '2xx', '4xx', '5xx', 'Other', 'Network', 'Resets', 'Invalid', 'P50 ms', 'P95 ms', 'P99 ms'],
  Object.entries(load.channels).map(([name, r]) => [name, r['2xx'], r['4xx'], r['5xx'], r.other, r.network,
    r.resets, r.invalid, r.p50.toFixed(2), r.p95.toFixed(2), r.p99.toFixed(2)]))
}

async function dryRun(base) {
  assert.equal(typeof workerRequire('execa').execa, 'function')
  const cookie = randomUUID()
  const token = randomUUID()
  const sessionId = randomUUID()
  const id = randomUUID()
  const session = { sessionId, uploadUrl: '/api/v1/uploads/' + sessionId + '/binary', method: 'PUT',
    headers: { 'Content-Type': 'video/mp4' } }
  const remote = putTarget(base, cookie, { ...session, uploadUrl: 'https://storage.invalid/upload' })
  assert.ok(!remote.headers.cookie && !remote.headers.authorization)
  const calls = []
  const ctx = { base, cookie, token, send: async (input, options) => {
    const { pathname } = new URL(input)
    calls.push(pathname)
    let data
    if (pathname === '/mcp') {
      assert.ok(!options.headers.cookie && options.headers.authorization === 'Bearer ' + token)
      const rpc = JSON.parse(options.body)
      assert.equal(rpc.params.name, 'search_assets')
      data = { id: rpc.id, result: { structuredContent: { items: [] } } }
    } else {
      assert.ok(options.headers.cookie === cookie && !options.headers.authorization)
      if (pathname.endsWith('/init')) data = session
      else if (pathname.endsWith('/binary')) assert.equal(options.method, 'PUT')
      else if (pathname.endsWith('/complete')) data = { asset: { id, processState: 'PENDING', mediaType: 'VIDEO',
        spaceType: JSON.parse(options.body).spaceType } }
      else data = { items: [], totalCount: 0 }
    }
    return { ok: true, status: 200, json: () => data }
  } }
  assert.equal(await upload(ctx, Buffer.of(1), 0), id)
  assert.equal(calls.length, 3)
  const load = await waves(ctx, performance.now(), 0)
  const jobs = Array.from({ length: videos }, () => ({ readyMs: 500, clipMs: 3000 }))
  assert.equal(load.channels.api['2xx'], 25)
  assert.equal(load.channels.mcp['2xx'], 25)
  assert.deepEqual(failuresFor(load, jobs, null), [])
  const stats = counters()
  for (const send of [
    async () => ({ ok: false, status: 503 }),
    async () => ({ ok: true, status: 200, json: () => ({ error: {} }) }),
    async () => { throw Object.assign(new Error(), { code: 'ECONNRESET' }) },
  ]) await search({ ...ctx, send }, 'mcp', 1, stats)
  assert.equal(stats['5xx'], 1)
  assert.equal(stats.invalid, 1)
  assert.equal(stats.resets, 1)
  load.channels.mcp = { ...summarize(stats), p99: 1501 }
  assert.equal(failuresFor(load, [], { oom: 1 }).length, 5)
  console.log('Offline checks passed: upload flow, credential isolation, 50-way API/MCP wave and failure gates.')
}

async function main(args) {
  const base = origin(args['app-origin'] ?? 'http://glim.localhost:8080')
  if (args['dry-run']) return dryRun(base)
  const cookie = await signIn(base, args)
  const token = args['mcp-token'] ?? process.env.GLIM_MCP_TOKEN
  const ctx = { base, cookie, token, send: request }
  // Reject invalid sessions or grants before creating persistent assets.
  for (const channel of token ? ['api', 'mcp'] : ['api']) {
    const response = await request(...searchRequest(ctx, channel, 1))
    check(response.ok && validSearch(channel, response, 1), channel + ' preflight failed (HTTP ' + response.status + ')')
  }
  const clips = []
  for (let i = 0; i < videos; i++) clips.push(await video(i))
  const monitor = args['docker-stats'] ? await dockerMonitor() : null
  await run(ctx, clips, monitor)
}

if (import.meta.main) await cli(help, ['app-origin', 'cookie', 'email', 'password', 'mcp-token'], ['docker-stats'], main)
