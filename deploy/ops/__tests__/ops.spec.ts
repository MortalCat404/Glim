import { spawnSync } from 'node:child_process'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { EventEmitter } from 'node:events'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildWebhookPayload, sendWebhookAlert, signFeishuTimestamp, signGenericPayload } from '../webhook-alert.mjs'

const ops = fileURLToPath(new URL('../', import.meta.url))
const deploy = dirname(ops)
const read = (path: string) => readFileSync(path, 'utf8')
const alert = { event: 'backup.failed', severity: 'warning', title: 'Backup', message: '检查归档',
  timestamp: '2026-01-01T00:00:00Z', details: { attempt: 2 } }
const secret = randomBytes(32).toString('hex')
const url = 'https://hooks.example.org/notify?key=' + secret

vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }))
vi.mock('node:http', () => ({ request: vi.fn() }))
vi.mock('node:https', () => ({ request: vi.fn() }))

describe('standalone webhook delivery', () => {
  afterEach(() => { vi.resetAllMocks(); vi.useRealTimers() })

  it('signs the exact generic JSON, including UTF-8, and pins a single verified address', async () => {
    const payload = buildWebhookPayload('generic', alert)
    expect(payload).toEqual(alert)
    const raw = JSON.stringify(alert)
    const expected = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')
    expect(signGenericPayload(secret, raw)).toBe(expected)
    expect(signGenericPayload(secret, raw + ' ')).not.toBe(expected)
    vi.mocked(lookup).mockResolvedValue([{ address: '1.1.1.1', family: 4 }])
    const end = vi.fn()
    const response = { statusCode: 204, destroy: vi.fn() }
    vi.mocked(httpsRequest).mockImplementationOnce(((_url, options, receive) => {
      expect(options.agent).toBe(false)
      expect(options.headers['X-Glim-Signature-256']).toBe(expected)
      expect(options.headers['Content-Length']).toBe(Buffer.byteLength(raw))
      const callback = vi.fn()
      options.lookup('hooks.example.org', {}, callback)
      expect(callback).toHaveBeenCalledWith(null, '1.1.1.1', 4)
      queueMicrotask(() => receive(response))
      return Object.assign(new EventEmitter(), { end })
    }) as typeof httpsRequest)
    await expect(sendWebhookAlert({ url, secret, alert })).resolves.toEqual({ status: 204 })
    expect(end).toHaveBeenCalledWith(raw)
    expect(lookup).toHaveBeenCalledTimes(1)
  })

  it('signs Feishu using epoch seconds and an empty message', () => {
    const timestamp = '1767225600'
    const expected = createHmac('sha256', timestamp + '\n' + secret).update('').digest('base64')
    expect(signFeishuTimestamp(secret, timestamp)).toBe(expected)
    expect(signFeishuTimestamp(secret, '1767225601')).not.toBe(expected)
    const payload = buildWebhookPayload('feishu', alert, { secret, timestamp })
    expect(payload).toMatchObject({ msg_type: 'interactive', sign: expected, timestamp,
      card: { elements: [{ text: { content: alert.message } }, { tag: 'note' }] } })
    expect(buildWebhookPayload('feishu', alert)).not.toHaveProperty('sign')
  })

  it.each(['generic', 'feishu', 'slack', 'discord'])('sanitizes summaries before formatting %s', provider => {
    const payload = buildWebhookPayload(provider, {
      event: 'job token=hidden-event', title: 'Backup Bearer hidden-token',
      summary: [
        'See https://hidden-user:hidden-pass@store.example.org/file?X-Amz-Signature=hidden-sig#hidden-hash',
        'http://store.example.org/path?hidden-query postgresql://hidden-user@db.example.org:5432/glim#hidden-fragment',
        'password="hidden pass" SECRET=hidden-secret api_key=hidden-api X-Amz-Signature=hidden-raw',
        '-----BEGIN PRIVATE KEY-----\nhidden-key\n-----END PRIVATE KEY-----',
      ].join(' '),
      timestamp: 'token=hidden-time',
    }, { channel: 'secret=hidden-channel' })
    const json = JSON.stringify(payload)
    expect(json).toContain('https://store.example.org/file')
    expect(json).toContain('postgresql://db.example.org:5432/glim')
    expect(json).toContain('[REDACTED]')
    expect(json).not.toMatch(/hidden|BEGIN PRIVATE|X-Amz-Signature|Bearer|[?#]/i)
  })

  it('signs only the sanitized generic body and drops unknown or nested details', async () => {
    const dirty = {
      ...alert, message: 'Read ' + url,
      details: {
        backupDir: 'https://store.example.org/base?X-Amz-Signature=' + secret,
        database: 'postgres://user:' + secret + '@db.example.org/glim?sslkey=' + secret,
        reason: 'Bearer ' + secret, exitCode: 1, stage: { raw: secret }, rawLog: secret,
      },
    }
    const expected = JSON.stringify({
      ...alert, message: 'Read https://hooks.example.org/notify',
      details: { backupDir: 'https://store.example.org/base', database: 'postgres://db.example.org/glim',
        reason: '[REDACTED]', exitCode: 1 },
    })
    const end = vi.fn()
    vi.mocked(lookup).mockResolvedValue([{ address: '1.1.1.1', family: 4 }])
    vi.mocked(httpsRequest).mockImplementationOnce(((_url, options, receive) => {
      expect(options.headers['X-Glim-Signature-256']).toBe(signGenericPayload(secret, expected))
      queueMicrotask(() => receive({ statusCode: 204, destroy: vi.fn() }))
      return Object.assign(new EventEmitter(), { end })
    }) as typeof httpsRequest)
    await expect(sendWebhookAlert({ url, secret, alert: dirty })).resolves.toEqual({ status: 204 })
    expect(end).toHaveBeenCalledWith(expected)
  })

  it('renders Slack plain text blocks and Discord embeds with mentions disabled', () => {
    const slack = buildWebhookPayload('slack', alert, { channel: 'ops' })
    expect(slack.blocks[1]).toEqual({ type: 'section', text: { type: 'plain_text', text: alert.message } })
    expect(slack.blocks[2].elements[0].text).toContain('ops')
    expect(buildWebhookPayload('discord', alert)).toMatchObject({
      allowed_mentions: { parse: [] }, embeds: [{ description: alert.message, timestamp: alert.timestamp }],
    })
    expect(() => buildWebhookPayload('unknown', alert)).toThrow()
  })

  it.each(['https://127.0.0.1', 'https://169.254.169.254', 'https://[::ffff:127.0.0.1]',
    'https://[::ffff:1.1.1.1]', 'http://localhost', 'https://localhost.', 'https://[::1]',
    'https://[fd00::1]', 'https://[fe80::1]', 'https://10.1.2.3', 'https://2130706433',
    'http://1.1.1.1', 'https://user@hooks.example.org'])('rejects %s before connecting', async target => {
    await expect(sendWebhookAlert({ url: target, secret, alert })).rejects.toThrow('SSRF')
    expect(httpsRequest).not.toHaveBeenCalled()
  })

  it('denies mixed DNS results and never extends the developer switch to metadata services', async () => {
    vi.mocked(lookup).mockResolvedValue([{ address: '1.1.1.1', family: 4 }, { address: '192.168.1.1', family: 4 }])
    await expect(sendWebhookAlert({ url, alert })).rejects.toThrow('SSRF')
    await expect(sendWebhookAlert({ url: 'http://169.254.169.254', alert, allowHttpLocal: true })).rejects.toThrow('SSRF')
    expect(httpsRequest).not.toHaveBeenCalled()
    expect(httpRequest).not.toHaveBeenCalled()
  })

  it('allows explicit loopback development only and stops at the first redirect', async () => {
    const destroy = vi.fn()
    vi.mocked(httpRequest).mockImplementationOnce(((_url, _options, receive) => {
      queueMicrotask(() => receive({ statusCode: 302, destroy, headers: { location: url } }))
      return Object.assign(new EventEmitter(), { end: vi.fn() })
    }) as typeof httpRequest)
    await expect(sendWebhookAlert({ url: 'http://localhost:8000', alert, allowHttpLocal: true }))
      .rejects.toThrow('HTTP 302')
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(httpsRequest).not.toHaveBeenCalled()
    expect(lookup).not.toHaveBeenCalled()
  })

  it('discards transport errors, invalid URLs, credentials and query strings', async () => {
    vi.mocked(lookup).mockRejectedValue(new Error(url))
    for (const target of [url, 'bad-' + secret]) {
      await expect(sendWebhookAlert({ url: target, alert, secret })).rejects.toThrow(/^Webhook delivery failed\. Check configuration and connectivity\.$/)
    }
    const result = spawnSync(process.execPath, [join(ops, 'webhook-alert.mjs'), '--title', 'Test', '--message', 'Test'],
      { env: { WEBHOOK_URL: 'https://127.0.0.1/?key=' + secret, WEBHOOK_SECRET: secret }, encoding: 'utf8' })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('SSRF')
    expect(result.stderr + result.stdout).not.toContain(secret)
  })

  it('includes DNS in the ten-second deadline', async () => {
    vi.useFakeTimers()
    vi.mocked(lookup).mockImplementation(() => new Promise(() => {}))
    const result = expect(sendWebhookAlert({ url, alert })).rejects.toThrow(/timeout/)
    await vi.advanceTimersByTimeAsync(10_000)
    await result
  })
})

describe('PostgreSQL operations with isolated command doubles', () => {
  let dir: string
  const backup = join(ops, 'pg-backup.sh')
  const restore = join(ops, 'pg-restore.sh')
  const walName = '00000001000000000000000A'
  const run = (script: string, args: string[], env = {}) => spawnSync(script, args, {
    cwd: dir, encoding: 'utf8', timeout: 15000,
    env: { PATH: dir + ':' + process.env.PATH, PGDATABASE: 'glim', BACKUP_DIR: join(dir, 'backups'), TMPDIR: dir, ...env },
  })
  function stub(name: string, code: string) {
    writeFileSync(join(dir, name), '#!/bin/sh\nset -eu\n' + code + '\n', { mode: 0o700 })
  }
  beforeEach(() => {
    dir = mkdtempSync(join(ops, '.ops-test-'))
    stub('sync', 'exit 0')
    stub('psql', `echo "$*" >> queries
case "$*" in
  *server_version_num*) echo 170006 ;;
  *pg_is_in_recovery*) echo f ;;
  *pg_namespace*) echo "\${OCCUPIED:-f}" ;;
  *count*) echo "$*" | grep -o 'public\\.[a-z_]*' | sed 's/public\\.//;s/$/|0/' ;;
  *) exit 1 ;;
esac`)
    stub('pg_dump', 'echo "$*" > dump-args; printf PGDMP > "${5#--file=}"')
    stub('pg_restore', 'echo "$*" > restored')
    stub('pg_basebackup', `dest=\${2#--pgdata=}
echo 17 > PG_VERSION
tar -cf "$dest/base.tar" PG_VERSION
tar -cf "$dest/pg_wal.tar" PG_VERSION
echo manifest > "$dest/backup_manifest"`)
    stub('pg_verifybackup', 'test -f "$1/PG_VERSION"')
    stub('pg_ctl', 'echo "$*" >> control')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function makeBackup(format = 'dump') {
    const result = run(backup, ['--format', format])
    expect(result.status, result.stderr).toBe(0)
    const root = join(dir, 'backups')
    return join(root, readdirSync(root)[0])
  }

  it('logs only the local database address and never echoes invalid connection input', () => {
    const local = join(dir, 'scripts', 'dev-local.mjs')
    mkdirSync(dirname(local))
    writeFileSync(local, read(join(deploy, '../scripts/dev-local.mjs')))
    // Keep all generated secrets in the fixture and stop before migrating.
    stub('pnpm', 'exit 9')
    const start = (database: string) => run(process.execPath, [local], { DATABASE_URL: database, SANDBOX_ORIGIN: '' })
    const valid = start('postgresql://hidden-user:hidden-pass@db.example.org:5433/glim?sslkey=hidden-key#hidden')
    expect(valid.status).toBe(9)
    expect(valid.stdout.trim()).toBe('[dev:local] Applying migrations to db.example.org:5433/glim...')
    expect(valid.stderr).not.toContain('hidden')
    const invalid = start('invalid hidden input')
    expect(invalid.status).toBe(1)
    expect(invalid.stderr).toContain('Invalid DATABASE_URL')
    expect(invalid.stdout + invalid.stderr).not.toContain('hidden')
  })

  it('parses each executable independently as sh and leaves dry runs side-effect free', () => {
    for (const file of [backup, restore]) expect(run('sh', ['-n', file]).status).toBe(0)
    for (const args of [[], ['--format', 'dump'], ['--mode', 'wal-archive', 'missing', walName]]) {
      expect(run(backup, [...args, '--dry-run']).stdout).toContain('dry-run')
    }
    expect(run(restore, ['--dry-run']).stdout).toContain('dry-run')
    expect(existsSync(join(dir, 'queries'))).toBe(false)
    expect(existsSync(join(dir, 'backups'))).toBe(false)
  })

  it('verifies metadata and dump before database access, including in dry runs', () => {
    const input = makeBackup()
    expect(read(join(dir, 'dump-args'))).toContain('--format=custom --no-owner --no-privileges')
    expect(JSON.parse(read(join(input, 'backup-meta.json')))).toMatchObject({
      timestamp: expect.stringMatching(/Z$/), pgVersion: 170006, format: 'dump', mode: 'base', sizeBytes: 5,
    })
    const args = ['--backup-dir', input]
    expect(run(restore, [...args, '--dry-run']).status).toBe(0)
    rmSync(join(dir, 'queries'))
    writeFileSync(join(input, 'glim.dump'), 'changed')
    for (const extra of [['--dry-run'], ['--confirm-destructive']]) {
      const result = run(restore, [...args, ...extra])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('SHA256SUMS')
    }
    expect(existsSync(join(dir, 'queries'))).toBe(false)
    expect(existsSync(join(dir, 'restored'))).toBe(false)
  })

  it('rejects non-empty databases and fails closed on unknown state, then verifies all tables', () => {
    const args = ['--backup-dir', makeBackup()]
    expect(run(restore, args, { OCCUPIED: 't' }).stderr).toContain('--confirm-destructive')
    expect(run(restore, args, { OCCUPIED: '?' }).status).not.toBe(0)
    expect(existsSync(join(dir, 'restored'))).toBe(false)
    const result = run(restore, [...args, '--confirm-destructive'], { OCCUPIED: 't' })
    expect(result.status, result.stderr).toBe(0)
    expect(read(join(dir, 'restored'))).toContain('--clean --if-exists --no-owner --no-privileges')
    expect(result.stdout).toContain('30/30')
    const migrations = ['0000_wave0_foundation', '0001_wave1_auth'].map(name =>
      read(join(deploy, '../packages/db/drizzle', name + '.sql'))).join('\n')
    const tables = [...migrations.matchAll(/CREATE TABLE (?:"public"\.)?"(\w+)"/g)].map(match => match[1])
    expect(tables).toHaveLength(30)
    for (const table of tables) expect(result.stdout).toContain(table + '|0')
  })

  it('cannot bypass checksums by omitting a file from the manifest', () => {
    const input = makeBackup()
    const manifest = join(input, 'SHA256SUMS')
    writeFileSync(manifest, read(manifest).split('\n').slice(1).join('\n'))
    const result = run(restore, ['--backup-dir', input, '--confirm-destructive'])
    expect(result.stderr).toContain('SHA256SUMS')
    expect(existsSync(join(dir, 'restored'))).toBe(false)
  })

  it('does not report success when a restored table is unreadable', () => {
    const input = makeBackup()
    stub('psql', 'case "$*" in *server_version_num*) echo 170006 ;; *count*) echo "users|1" ;; *) echo f ;; esac')
    const result = run(restore, ['--backup-dir', input])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('30 readable Glim tables')
    expect(result.stdout).not.toContain('Recovery verified')
  })

  it('detects overlapping physical ancestors in both directions before any dry run returns', () => {
    const root = join(dir, 'cluster')
    const alias = join(dir, 'alias')
    const nested = join(alias, 'future', 'nested')
    mkdirSync(root)
    symlinkSync(root, alias)
    const snapshot = makeBackup('base')
    for (const [data, wal] of [[root, nested], [nested, root], [root, alias]]) {
      const paths = ['--data-dir', data, '--wal-dir', wal]
      const env = { PGDATA: data, WAL_ARCHIVE_DIR: wal }
      for (const result of [
        run(restore, [...paths, '--dry-run']),
        run(restore, ['--backup-dir', snapshot, ...paths, '--dry-run']),
        run(backup, ['--wal-dir', wal, '--dry-run'], { PGDATA: data }),
        run(backup, ['--mode', 'wal-archive', 'missing', walName, '--dry-run'], env),
        run(backup, ['--mode', 'wal-archive', 'missing', walName], env),
      ]) {
        expect(result.status).toBe(1)
        expect(result.stderr).toMatch(/outside.*(PGDATA|WAL archive)/)
      }
    }
    expect(existsSync(join(root, 'future'))).toBe(false)
    const sibling = root + '-wal'
    mkdirSync(sibling)
    expect(run(restore, ['--data-dir', root, '--wal-dir', sibling, '--dry-run']).status).toBe(0)
    expect(run(backup, ['--wal-dir', sibling, '--dry-run'], { PGDATA: root }).status).toBe(0)
  })

  it.each([
    ['base.tar', '../escape'], ['pg_wal.tar', 'absolute'], ['pg_wal.tar', 'symlink'],
    ['base.tar', 'hardlink'], ['base.tar', 'fifo'],
  ])('rejects %s with a %s member before any extraction, even with valid checksums', (archive, member) => {
    const input = makeBackup('base')
    const wal = join(dir, 'wal')
    const data = join(dir, 'data')
    mkdirSync(wal)
    writeFileSync(join(dir, 'escape'), 'fixture')
    writeFileSync(join(wal, 'regular'), 'content')
    const names = [member]
    if (member === 'absolute') names[0] = join(dir, 'escape')
    if (member === 'symlink') symlinkSync('regular', join(wal, member))
    if (member === 'hardlink') {
      linkSync(join(wal, 'regular'), join(wal, member))
      names.unshift('regular')
    }
    if (member === 'fifo') expect(run('mkfifo', [join(wal, member)]).status).toBe(0)
    const path = join(input, archive)
    // Preserve absolute and parent components when creating the fixture only.
    const tar = run('tar', ['-P', '-cf', path, '-C', wal, ...names])
    expect(tar.status, tar.stderr).toBe(0)
    const manifest = join(input, 'SHA256SUMS')
    const hash = createHash('sha256').update(readFileSync(path)).digest('hex')
    writeFileSync(manifest, read(manifest).split('\n').map(line =>
      line.endsWith('  ' + archive) ? hash + '  ' + archive : line).join('\n'))
    stub('tar', 'case "$1" in *x*) touch extracted; exit 1 ;; esac\nPATH=${PATH#*:} exec tar "$@"')
    stub('id', 'echo 10001')
    for (const flags of [['--dry-run'], ['--confirm-destructive']]) {
      const result = run(restore, ['--backup-dir', input, '--data-dir', data, '--wal-dir', wal, ...flags])
      expect(result.status).toBe(1)
      expect(result.stdout).toContain('SHA256SUMS verified')
      expect(result.stderr).toContain('Unsafe tar member')
    }
    expect(existsSync(join(dir, 'extracted'))).toBe(false)
    expect(existsSync(data)).toBe(false)
  })

  it('guards PGDATA and validates PITR target before staging a physical backup', () => {
    const data = join(dir, 'cluster')
    const wal = join(dir, 'wal')
    mkdirSync(wal)
    const args = ['--backup-dir', makeBackup('base'), '--data-dir', data, '--wal-dir', wal]
    expect(run(restore, [...args, '--dry-run', '--target-time', "2026-01-01'"]).status).not.toBe(0)
    const target = '2026-01-01T00:00:00Z'
    expect(run(restore, [...args, '--dry-run', '--target-time', target]).stdout).toContain('recovery.signal')
    expect(existsSync(data)).toBe(false)
    mkdirSync(data)
    writeFileSync(join(data, 'PG_VERSION'), '17')
    expect(run(restore, args).stderr).toContain('--confirm-destructive')
    // Only test command doubles, even when CI runs as root.
    stub('id', 'echo 10001')
    const result = run(restore, [...args, '--confirm-destructive', '--target-time', target])
    expect(result.status, result.stderr).toBe(0)
    expect(existsSync(join(data, 'recovery.signal'))).toBe(true)
    expect(read(join(data, 'postgresql.auto.conf'))).toContain("recovery_target_time = '" + target + "'")
    expect(read(join(data, 'postgresql.auto.conf'))).toContain('restore_command')
    expect(read(join(data + '.previous', 'PG_VERSION'))).toBe('17')
    expect(read(join(dir, 'control'))).toContain('stop')
  })

  it('retries uploads without overwriting WAL and rejects corrupt segments at replay', () => {
    const args = ['--mode', 'wal-archive', 'incoming', walName]
    const input = join(dir, 'incoming')
    writeFileSync(input, 'first')
    stub('upload', 'echo "$PRIVATE" >&2; exit 1')
    const failed = run(backup, args, { BACKUP_UPLOAD_CMD: 'upload', PRIVATE: secret })
    expect(failed.status).not.toBe(0)
    expect(failed.stderr).toContain('Backup upload failed')
    expect(failed.stderr).not.toContain(secret)
    stub('upload', 'echo "$2" > uploaded')
    const retry = run(backup, args, { BACKUP_UPLOAD_CMD: 'upload' })
    expect(retry.status, retry.stderr).toBe(0)
    expect(read(join(dir, 'uploaded')).trim()).toBe('wal/' + walName + '/' + createHash('sha256').update('first').digest('hex'))
    const wal = join(dir, 'backups/wal')
    writeFileSync(input, 'conflict')
    expect(run(backup, args).stderr).toContain('checksum conflict')
    expect(read(join(wal, walName))).toBe('first')
    expect(run(backup, ['--mode', 'wal-archive', 'incoming', '../file']).status).not.toBe(0)
    mkdirSync(join(dir, 'pg_wal'))
    const fetch = ['--fetch-wal', wal, walName, 'pg_wal/RECOVERYXLOG']
    expect(run(restore, fetch).status).toBe(0)
    writeFileSync(join(wal, walName), 'corrupt')
    expect(run(restore, fetch).status).toBe(126)
  })

  it.each([['aws', 'BACKUP_S3_URI', 's3://'], ['ossutil', 'BACKUP_OSS_URI', 'oss://']])(
    'passes the local WAL copy and its content address to %s', (tool, key, scheme) => {
      stub(tool, 'echo "$*" > arguments')
      writeFileSync(join(dir, 'segment'), 'sample')
      const uri = scheme + 'example-backups/cluster'
      const result = run(backup, ['--mode', 'wal-archive', 'segment', walName], { [key]: uri })
      expect(result.status, result.stderr).toBe(0)
      const args = read(join(dir, 'arguments'))
      expect(args).toContain('cp ' + join(dir, 'backups/wal', walName) + ' ' + uri + '/wal/' + walName + '/')
    })
})

describe('production overlays', () => {
  // Resolve the workspace's locked YAML parser through the test toolchain.
  const require = createRequire(import.meta.url)
  const yaml = require(require.resolve('yaml', { paths: [dirname(require.resolve('vitest'))] }))
  it('tunes PG17 for NVMe with a smaller development command and limits each container', () => {
    const services = yaml.parse(read(join(deploy, 'docker-compose.yml')), { merge: true }).services
    const dev = yaml.parse(read(join(deploy, 'docker-compose.dev.yml'))).services
    expect(services.postgres.image).toBe('postgres:17-alpine')
    expect(services.postgres.shm_size).toBe('${PG_SHM_SIZE:-1g}')
    expect(dev.postgres.shm_size).toBe('${PG_SHM_SIZE:-128m}')
    for (const [service, defaults] of [
      [services.postgres, ['3GB', '8MB', '512MB', '1.1', '500']],
      [dev.postgres, ['128MB', '4MB', '64MB', '4', '-1']],
    ] as const) {
      const settings = ['shared_buffers', 'work_mem', 'maintenance_work_mem', 'random_page_cost', 'log_min_duration_statement']
      const vars = ['PG_SHARED_BUFFERS', 'PG_WORK_MEM', 'PG_MAINTENANCE_WORK_MEM', 'PG_RANDOM_PAGE_COST', 'PG_LOG_MIN_DURATION_MS']
      const command = service.command.join(' ')
      for (const [i, key] of settings.entries()) {
        expect(command).toContain('-c ' + key + '=${' + vars[i] + ':-' + defaults[i] + '}')
      }
      for (const flag of ['fsync=on', 'synchronous_commit=on', 'log_parameter_max_length=0']) {
        expect(command).toContain('-c ' + flag)
      }
    }
    for (const name of ['postgres', 'nginx', 'api', 'worker']) {
      const service = services[name]
      expect(service.restart).toBe('unless-stopped')
      expect(service.cpus).toBeGreaterThan(0)
      expect(service.mem_limit).toMatch(/^[1-9]\d*[mg]$/)
      expect(service.pids_limit).toBeGreaterThan(0)
      expect(service.healthcheck?.test).toBeTruthy()
    }
    expect(services.api.healthcheck.test.join(' ')).toContain('http://127.0.0.1:3000/healthz')
    expect(services.worker.healthcheck.test.join(' ')).toContain('/tmp/glim-worker.health')
    expect(services.api).toMatchObject({ read_only: true, cap_drop: ['ALL'], security_opt: ['no-new-privileges:true'] })
    expect(services.api.tmpfs[0]).toMatch(/^\/tmp:rw,noexec,nosuid,nodev,/)
    expect(services.api.environment.AI_SELF_HOSTED_ALLOWED_HOSTS).toBe('${AI_SELF_HOSTED_ALLOWED_HOSTS:-}')
    expect(services.worker.environment).not.toHaveProperty('AI_SELF_HOSTED_ALLOWED_HOSTS')
  })

  it('requires a nonempty PostgreSQL password for every base service and confines local to the dev override', () => {
    const source = read(join(deploy, 'docker-compose.yml'))
    const required = '${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in deploy/.env}'
    expect(source).not.toContain('${POSTGRES_PASSWORD:-local}')
    const base = yaml.parse(source, { merge: true }).services
    const dev = yaml.parse(read(join(deploy, 'docker-compose.dev.yml'))).services
    expect(base.postgres.environment.POSTGRES_PASSWORD).toBe(required)
    expect(dev.postgres.environment.POSTGRES_PASSWORD).toBe('local')
    for (const name of ['api', 'worker']) {
      const databaseUrl = base[name].environment.DATABASE_URL
      expect(databaseUrl).toContain(':' + required + '@postgres:5432/')
      expect(databaseUrl).not.toContain(':-local')
      expect(dev[name].environment.DATABASE_URL).toBe(databaseUrl.replace(required, 'local'))
    }
    expect(read(join(deploy, '.env.example'))).toMatch(/^POSTGRES_PASSWORD=$/m)
  })

  it.each(['nginx.conf', 'nginx.prod.conf'])('contains SPA frames and serves just two sandbox paths in %s', name => {
    const [main, sandbox] = read(join(deploy, 'nginx', name)).split('# BEGIN SANDBOX')
    const spa = main.slice(main.lastIndexOf('location / {'))
    const headers = spa.includes('add_header') ? spa : main.slice(main.lastIndexOf('    server {'))
    expect(headers).toContain(`add_header Content-Security-Policy "frame-src \${PARENT_FRAME_SRC}; frame-ancestors 'self'; object-src 'none'; base-uri 'self'" always;`)
    for (const key of ['X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options']) {
      expect(headers).toContain('add_header ' + key)
    }
    expect(sandbox.match(/location [^{]+/g)).toEqual(['location = /runner.html ', 'location = /healthz ', 'location / '])
    expect(sandbox).toContain('location / { return 404; }')
    expect(sandbox).not.toMatch(/glim-web|proxy_pass|return 30[12378]/)
  })

  it('keeps production media internal and isolates the runner from the main site', () => {
    const config = read(join(deploy, 'nginx/nginx.prod.conf'))
    const [main, sandbox] = config.split('# BEGIN SANDBOX')
    expect(main).toContain('ssl_protocols TLSv1.2 TLSv1.3;')
    expect(main).toContain('access_log off;')
    expect(main).toContain('error_log /dev/stderr crit;')
    for (const host of [main, sandbox]) expect(host).toMatch(/listen 443 ssl;\s+http2 on;/)
    expect(main).toContain('~^/assets/ "public, max-age=31536000, immutable";')
    expect(config.match(/immutable/g)).toHaveLength(1)
    expect(main).toContain('limit_req_status 429;')
    const api = main.split('location ~ ^/(api/')[1].split('}')[0]
    for (const [zone, key] of [['auth', 'auth_ip'], ['uploads', 'upload_ip'], ['mcp', 'mcp_ip'], ['api', 'api_ip']]) {
      expect(main).toContain('limit_req_zone $' + key + ' zone=' + zone + ':')
      expect(api).toContain('limit_req zone=' + zone + ' burst=')
    }
    expect(main).toContain('add_header X-Frame-Options DENY always;')
    expect(main).toContain('proxy_ssl_verify on;')
    for (const suffix of ['cache', 'nocache']) {
      const location = main.split('/_internal/upstream-' + suffix + '/')[1].split('}')[0]
      expect(location).toContain('internal;')
      expect(location).toContain('proxy_pass_request_headers off;')
      for (const header of ['Cookie', 'Authorization']) {
        expect(location).toContain('proxy_set_header ' + header + ' "";')
      }
      for (const header of ['Set-Cookie', 'Cache-Control', 'ETag', 'Location']) {
        expect(location).toContain('proxy_hide_header ' + header + ';')
      }
      expect(location).toContain(suffix === 'cache' ? 'proxy_cache_lock on;' : 'proxy_cache off;')
    }
    expect(sandbox).toContain('server_name glim-sandbox.example.net;')
    expect(sandbox).toContain('frame-ancestors https://glim.example.com;')
    expect(sandbox).toContain("connect-src 'none'")
    expect(sandbox).not.toMatch(/proxy_pass|glim-web/)
  })
  it.each([
    ['s3', ['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']],
    ['aliyun-oss', ['OSS_REGION', 'OSS_BUCKET', 'OSS_ENDPOINT', 'OSS_INTERNAL_ENDPOINT', 'OSS_ACCESS_KEY_ID', 'OSS_ACCESS_KEY_SECRET']],
  ] as const)('requires scoped %s credentials on the two storage consumers only', (driver, required) => {
    const source = read(join(deploy, 'docker-compose.' + driver + '.yml'))
    const { services } = yaml.parse(source, {
      merge: true, customTags: [{ tag: '!override', collection: 'seq', resolve: (seq: unknown) => seq }],
    })
    for (const name of ['api', 'worker']) {
      const env = services[name].environment
      expect(env.STORAGE_DRIVER).toBe(driver)
      for (const key of required) expect(env[key]).toMatch(new RegExp('^\\$\\{' + key + ':\\?[^}]+\\}$'))
      if (driver === 's3') expect(env).toMatchObject({
        S3_INTERNAL_ENDPOINT: '${S3_INTERNAL_ENDPOINT:-}', S3_FORCE_PATH_STYLE: '${S3_FORCE_PATH_STYLE:-false}',
      })
    }
    expect(services.nginx.environment).toEqual({ API_UPSTREAM: 'api:3000' })
    expect(source).toContain('volumes: !override')
    expect(JSON.stringify(services.nginx)).not.toMatch(/storage|\.env|ACCESS_KEY|SECRET/)
    expect(services.postgres.environment.POSTGRES_PASSWORD).toContain('${POSTGRES_PASSWORD:?')
  })
})

describe('operator documentation', () => {
  const root = dirname(deploy)
  it('resolves local links and keeps bilingual startup commands in sync', () => {
    for (const name of ['README.md', 'README.zh-CN.md', 'docs/deployment.md', 'docs/deployment.zh-CN.md',
      'docs/backup-restore.md', 'docs/security-model.md', 'docs/mcp-guide.md']) {
      const file = join(root, name)
      const content = read(file)
      for (const [, href] of content.matchAll(/\]\(([^)]+)\)/g)) {
        if (href.startsWith('#') || href.startsWith('https://') || href.startsWith('http://')) continue
        expect(existsSync(join(dirname(file), href.split('#')[0])), name + ' links to ' + href).toBe(true)
      }
    }
    for (const prefix of ['README', 'docs/deployment']) {
      const snippets = (suffix: string) =>
        read(join(root, prefix + suffix)).match(/```sh\n[\s\S]*?```/g)
      expect(snippets('.md')).toEqual(snippets('.zh-CN.md'))
    }
  })
})
