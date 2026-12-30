// Local zero-Docker development runner: PostgreSQL + API + Worker + Sandbox + Vite HMR.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const localDir = join(root, '.glim-local')
const storageDir = process.env.LOCAL_STORAGE_ROOT || join(localDir, 'storage')
const secretsFile = join(localDir, 'dev-secrets.json')

mkdirSync(storageDir, { recursive: true })

function loadOrCreateSecrets() {
  if (existsSync(secretsFile)) {
    try {
      const parsed = JSON.parse(readFileSync(secretsFile, 'utf8'))
      if (typeof parsed.authSecret === 'string' && parsed.authSecret.length >= 32
        && typeof parsed.masterEncryptionKey === 'string' && parsed.masterEncryptionKey.length >= 32) {
        return parsed
      }
    } catch { /* regenerate */ }
  }
  const generated = {
    authSecret: randomBytes(32).toString('hex'),
    masterEncryptionKey: randomBytes(32).toString('hex'),
  }
  writeFileSync(secretsFile, JSON.stringify(generated, null, 2) + '\n', { mode: 0o600 })
  return generated
}

const persisted = loadOrCreateSecrets()
const webPort = Number(process.env.WEB_PORT || 5173)
const apiPort = Number(process.env.API_PORT || 3000)
const sandboxPort = Number(process.env.SANDBOX_PORT || 5174)
const appOrigin = process.env.APP_ORIGIN || `http://glim.localhost:${webPort}`
const sandboxOrigin = process.env.SANDBOX_ORIGIN ?? `http://glim-sandbox.localhost:${sandboxPort}`
const databaseUrl = process.env.DATABASE_URL || 'postgresql://127.0.0.1:5432/glim'
const authSecret = process.env.AUTH_SECRET || persisted.authSecret
const masterEncryptionKey = process.env.MASTER_ENCRYPTION_KEY || persisted.masterEncryptionKey

const sharedEnv = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  APP_ORIGIN: appOrigin,
  SANDBOX_ORIGIN: sandboxOrigin,
  STORAGE_DRIVER: process.env.STORAGE_DRIVER || 'local',
  LOCAL_STORAGE_ROOT: storageDir,
  MEDIA_ACCEL_MODE: 'direct',
  AUTH_SECRET: authSecret,
  MASTER_ENCRYPTION_KEY: masterEncryptionKey,
}

const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const tsxBin = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx')

// 1. Ensure sandbox single-file bundle exists when sandbox origin is configured
const runnerPath = join(root, 'apps', 'sandbox', 'dist', 'runner.html')
if (sandboxOrigin && !existsSync(runnerPath)) {
  console.log('[dev:local] Building isolated sandbox runner.html...')
  const buildRes = spawnSync(pnpmBin, ['--filter', '@glim/sandbox', 'build'], { cwd: root, stdio: 'inherit', env: sharedEnv })
  if (buildRes.status !== 0) process.exit(buildRes.status ?? 1)
}

// 2. Apply database migrations. URL parse errors can include the original input.
let url
try {
  url = new URL(databaseUrl)
} catch {
  console.error('[dev:local] Invalid DATABASE_URL')
  process.exit(1)
}
console.log(`[dev:local] Applying migrations to ${url.hostname}${url.port ? ':' + url.port : ''}${url.pathname}...`)
const migrateRes = spawnSync(pnpmBin, ['run', 'db:migrate'], { cwd: root, stdio: 'inherit', env: sharedEnv })
if (migrateRes.status !== 0) {
  console.error('\n[dev:local] Migration failed. Ensure PostgreSQL 17+ is running and the target database exists (e.g. `createdb glim`).')
  process.exit(migrateRes.status ?? 1)
}

// 3. Start isolated cross-site sandbox server (if configured)
let sandboxServer = null
if (sandboxOrigin) {
  let runnerHtml = readFileSync(runnerPath, 'utf8')
  let runnerMtime = statSync(runnerPath).mtimeMs
  function readRunnerHtml() {
    try {
      const mtime = statSync(runnerPath).mtimeMs
      if (mtime !== runnerMtime) {
        runnerHtml = readFileSync(runnerPath, 'utf8')
        runnerMtime = mtime
      }
    } catch { /* keep serving last good bundle while rebuilding */ }
    return runnerHtml
  }
  const csp = [
    "default-src 'none'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    'img-src data: blob:',
    "font-src 'self' data:",
    'media-src data: blob:',
    "connect-src 'none'",
    "worker-src 'none'",
    "child-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors ${appOrigin}`,
  ].join('; ')

  sandboxServer = createServer((req, res) => {
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', csp)
    if (pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('ok\n')
      return
    }
    if (pathname === '/runner.html' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
      if (req.method === 'GET') res.end(readRunnerHtml())
      else res.end()
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((resolveReady, rejectReady) => {
    sandboxServer.once('error', rejectReady)
    sandboxServer.listen(sandboxPort, '127.0.0.1', () => resolveReady(undefined))
  })
  console.log(`[sandbox] Ready at ${sandboxOrigin}/runner.html`)
}

const children = []
let shuttingDown = false

function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  if (sandboxServer) sandboxServer.close()
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM')
  }
  setTimeout(() => process.exit(code), 300).unref()
}

for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => shutdown(0))

function launch(name, command, args, env) {
  const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  children.push(child)
  const forward = (stream, target) => {
    let buffer = ''
    stream.on('data', chunk => {
      buffer += chunk.toString()
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) target.write(`[${name}] ${line}\n`)
    })
    stream.on('end', () => {
      if (buffer) target.write(`[${name}] ${buffer}\n`)
    })
  }
  forward(child.stdout, process.stdout)
  forward(child.stderr, process.stderr)
  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[${name}] exited unexpectedly (code=${code}, signal=${signal})`)
      shutdown(code || 1)
    }
  })
  return child
}

const watchArgs = [
  'watch', '--clear-screen=false', '--exclude', '.glim-local/**', '--exclude', '**/dist/**', '--conditions=@glim/source',
]

// 4. Start API (restarts automatically on API or @glim/* source changes)
launch('api', tsxBin, [...watchArgs, 'apps/api/src/server.ts'], {
  ...sharedEnv,
  PORT: String(apiPort),
})

// Wait for API health so pg-boss queues are created before worker starts
const apiHealthUrl = `http://127.0.0.1:${apiPort}/api/auth/ok`
const deadline = Date.now() + 30_000
while (Date.now() < deadline) {
  try {
    const res = await fetch(apiHealthUrl)
    if (res.ok) break
  } catch { /* retry */ }
  await new Promise(r => setTimeout(r, 300))
}
console.log(`[api] Ready on http://127.0.0.1:${apiPort} (proxied via ${appOrigin})`)

// 5. Start Worker (restarts automatically on worker or @glim/* source changes)
launch('worker', tsxBin, [...watchArgs, 'apps/worker/src/main.ts'], sharedEnv)

// 6. Start Vite Web Dev Server
launch('web', pnpmBin, ['--filter', '@glim/web', 'dev', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'], {
  ...sharedEnv,
  VITE_SANDBOX_ORIGIN: sandboxOrigin,
  API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
})

console.log(`
Glim local dev stack is starting:
  Web App:   ${appOrigin}
  Sandbox:   ${sandboxOrigin || '(disabled)'}
  MCP URL:   ${appOrigin}/mcp
  Storage:   ${storageDir}
`)
