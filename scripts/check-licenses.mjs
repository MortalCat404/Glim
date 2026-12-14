import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, join, relative } from 'node:path'

const allowed = new Set([
  'MIT', 'Apache-2.0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD',
  'Unlicense', 'CC0-1.0', 'CC-BY-4.0', 'CC-BY-3.0', 'BlueOak-1.0.0',
  'Zlib', 'Python-2.0', 'WTFPL', 'Artistic-2.0', 'MIT-0', 'PostgreSQL',
])

const allowedWithExceptions = new Set([
  'Apache-2.0 WITH LLVM-exception',
])

// Strictly scoped, reviewed third-party exceptions documented in NOTICE & AGENTS.md.
// All copyleft GPL/AGPL/SSPL/BUSL and unreviewed LGPL/MPL/custom licenses remain rejected.
const reviewedExceptions = [
  {
    match: /^lightningcss(?:-[a-z0-9-]+)?$/,
    license: 'MPL-2.0',
  },
  {
    match: /^@img\/sharp-libvips-[a-z0-9-]+$/,
    license: 'LGPL-3.0-or-later',
  },
  {
    match: /^gsap$/,
    license: "Standard 'no charge' license: https://gsap.com/standard-license.",
  },
]

function isReviewedException(name, value) {
  if (typeof name !== 'string' || typeof value !== 'string') return false
  return reviewedExceptions.some(entry => entry.match.test(name) && entry.license === value)
}

// Parse all operands, even after the boolean result is known. A malformed
// suffix must invalidate the expression. SPDX gives AND precedence over OR.
function permitsExpression(expression) {
  const tokens = expression.match(/[^\s()]+|[()]/g) ?? []
  let cursor = 0

  function identifier() {
    const token = tokens[cursor++]
    if (!token || !/^[A-Za-z0-9][A-Za-z0-9.+:-]*$/.test(token) ||
        ['AND', 'OR', 'WITH'].includes(token)) {
      throw new SyntaxError('Expected an SPDX identifier')
    }
    return token
  }

  function term() {
    if (tokens[cursor] === '(') {
      cursor++
      const result = disjunction()
      if (tokens[cursor++] !== ')') throw new SyntaxError('Expected )')
      return result
    }

    const id = identifier()
    if (tokens[cursor] === 'WITH') {
      cursor++
      const exception = identifier()
      return allowedWithExceptions.has(`${id} WITH ${exception}`)
    }
    // Exact matches only. GPL*, AGPL*, LGPL*, SSPL*, EUPL*, BUSL*, CPAL*,
    // OSL* and unknown identifiers all fail this branch.
    return allowed.has(id)
  }

  function conjunction() {
    let result = term()
    while (tokens[cursor] === 'AND') {
      cursor++
      const right = term()
      result = result && right
    }
    return result
  }

  function disjunction() {
    let result = conjunction()
    while (tokens[cursor] === 'OR') {
      cursor++
      const right = conjunction()
      result = result || right
    }
    return result
  }

  try {
    return disjunction() && cursor === tokens.length
  } catch (error) {
    if (error instanceof SyntaxError) return false
    throw error
  }
}

function permitsLicense(value) {
  // Legacy npm arrays list alternative licenses, often as { type, url }.
  if (Array.isArray(value)) return value.some(permitsLicense)
  const expression = typeof value === 'string' ? value : value?.type
  return typeof expression === 'string' && permitsExpression(expression)
}

const root = process.cwd()
const packages = new Set()
const moduleTrees = new Set()
const violations = []

function directories(parent) {
  if (!existsSync(parent)) return []
  return readdirSync(parent, { withFileTypes: true })
    .filter(entry => !entry.name.startsWith('.') && (entry.isDirectory() || entry.isSymbolicLink()))
    .map(entry => join(parent, entry.name))
}

function inspectPackage(directory) {
  const path = realpathSync(directory)
  if (packages.has(path)) return
  const manifest = join(path, 'package.json')
  if (!existsSync(manifest)) return
  packages.add(path)
  try {
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
    const license = pkg.license ?? pkg.licenses
    if (!permitsLicense(license) && !isReviewedException(pkg.name, license)) {
      const label = `${pkg.name ?? relative(root, path)}@${pkg.version ?? '?'}`
      violations.push(`${label} — ${JSON.stringify(license) ?? '<missing>'} (${relative(root, path)})`)
    }
  } catch (error) {
    violations.push(`${relative(root, manifest)} — ${error.message}`)
  }
  scanModules(join(path, 'node_modules'))
}

function scanModules(directory) {
  if (!existsSync(directory)) return
  const path = realpathSync(directory)
  if (moduleTrees.has(path)) return
  moduleTrees.add(path)

  for (const entry of directories(path)) {
    if (basename(entry).startsWith('@')) {
      for (const scoped of directories(entry)) inspectPackage(scoped)
    } else {
      inspectPackage(entry)
    }
  }

  // Cover unlinked dependencies in the pnpm virtual store and hoisted links.
  const store = join(path, '.pnpm')
  for (const entry of directories(store)) {
    scanModules(basename(entry) === 'node_modules' ? entry : join(entry, 'node_modules'))
  }
}

scanModules(join(root, 'node_modules'))
for (const directory of directories(join(root, 'packages'))) inspectPackage(directory)
for (const directory of directories(join(root, 'apps'))) inspectPackage(directory)

if (violations.length) {
  console.error(`License check failed for ${violations.length} of ${packages.size} packages:`)
  for (const message of violations.sort()) console.error(`  ${message}`)
  process.exitCode = 1
} else if (packages.size === 0) {
  console.log('0 packages found. Run pnpm install to check dependencies.')
} else {
  console.log(`License check passed for ${packages.size} packages.`)
}
