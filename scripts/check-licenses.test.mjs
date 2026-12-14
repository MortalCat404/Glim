import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

function fixture(t) {
  const cwd = mkdtempSync(join(import.meta.dirname, '.license-test-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  return {
    add(path, name, fields) {
      const directory = join(cwd, path)
      mkdirSync(directory, { recursive: true })
      writeFileSync(join(directory, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...fields }))
      return directory
    },
    run() {
      const result = spawnSync(process.execPath, [join(import.meta.dirname, 'check-licenses.mjs')], {
        cwd, encoding: 'utf8',
      })
      assert.ifError(result.error)
      return result
    },
  }
}

test('accepts alternatives, consumes nested operands and counts a linked package once', t => {
  const { add, run } = fixture(t)
  const stored = add('node_modules/.pnpm/a@1/node_modules/@example/a', '@example/a', {
    license: '(MIT OR GPL-3.0-only) AND (BSD-3-Clause OR (MIT AND ISC))',
  })
  const local = add('packages/example', '@glim/example', { license: 'MIT OR ISC AND LGPL-2.1-only' })
  mkdirSync(join(local, 'node_modules'))
  symlinkSync(stored, join(local, 'node_modules/a'), 'junction')
  add('node_modules/b', 'b', { licenses: [{ type: 'AGPL-3.0' }, { type: 'Apache-2.0' }] })
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /3 packages/)
})

test('lists every rejected package, including unlinked, nested and workspace packages', t => {
  const { add, run } = fixture(t)
  add('node_modules/@example/a', '@example/a', { license: '(MIT OR ISC) AND GPL-2.0-only' })
  add('node_modules/@example/a/node_modules/b', 'b', { license: 'MIT OR (' })
  add('node_modules/.pnpm/c@1/node_modules/c', 'c', { licenses: ['SSPL-1.0', 'Unknown'] })
  add('packages/example', '@glim/example', {})
  const result = run()
  assert.equal(result.status, 1)
  for (const [name, value] of [
    ['@example/a', 'GPL-2.0-only'], ['b', 'MIT OR ('], ['c', 'SSPL-1.0'], ['@glim/example', '<missing>'],
  ]) {
    assert.ok(result.stderr.split('\n').some(line => line.includes(name + '@1.0.0') && line.includes(value)))
  }
})

test('rejects copyleft, source-available and unrecognized licenses without an allowed alternative', t => {
  const { add, run } = fixture(t)
  const denied = [
    'GPL-3.0-only', 'AGPL-3.0-or-later', 'LGPL-2.1+', 'SSPL-1.0',
    'EUPL-1.2', 'BUSL-1.1', 'CPAL-1.0', 'OSL-3.0', 'LicenseRef-Unknown',
    'MIT AND (Apache-2.0 OR ISC) AND LGPL-3.0-only', 'MIT OR GPL-3.0-only)',
  ]
  denied.forEach((license, i) => add(`node_modules/pkg-${i}`, `pkg-${i}`, { license }))
  const result = run()
  assert.equal(result.status, 1)
  for (const license of denied) assert.ok(result.stderr.includes(JSON.stringify(license)))
})

test('permits only exact reviewed exceptions and still rejects unreviewed MPL/LGPL/custom licenses', t => {
  const { add, run } = fixture(t)
  add('node_modules/lightningcss', 'lightningcss', { license: 'MPL-2.0' })
  add('node_modules/@img/sharp-libvips-linux-x64', '@img/sharp-libvips-linux-x64', { license: 'LGPL-3.0-or-later' })
  add('node_modules/gsap', 'gsap', { license: "Standard 'no charge' license: https://gsap.com/standard-license." })
  add('node_modules/@bytecodealliance/jco-transpile', '@bytecodealliance/jco-transpile', { license: '(Apache-2.0 WITH LLVM-exception)' })
  add('apps/web', '@glim/web', { license: 'Apache-2.0' })
  const passResult = run()
  assert.equal(passResult.status, 0, passResult.stderr)
  assert.match(passResult.stdout, /5 packages/)

  add('node_modules/other-mpl', 'other-mpl', { license: 'MPL-2.0' })
  add('node_modules/other-lgpl', 'other-lgpl', { license: 'LGPL-3.0-or-later' })
  add('node_modules/gpl-exc', 'gpl-exc', { license: 'GPL-2.0-only WITH Classpath-exception-2.0' })
  const failResult = run()
  assert.equal(failResult.status, 1)
  assert.ok(failResult.stderr.includes('other-mpl@1.0.0'))
  assert.ok(failResult.stderr.includes('other-lgpl@1.0.0'))
  assert.ok(failResult.stderr.includes('gpl-exc@1.0.0'))
})
