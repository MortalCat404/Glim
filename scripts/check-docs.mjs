import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  '.turbo',
  '.glim-local',
  '.tmp',
  'coverage',
  'build',
])

const EXTERNAL_SCHEME_RE = /^(?:https?:|mailto:|tel:|data:)/i
const LOCAL_PATH_RE = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)/
const STALE_PATTERNS = [
  {
    pattern: /In Task 0\.1 the workspace directories are still empty/i,
    reason: 'stale Wave 0 Task 0.1 placeholder text',
  },
  {
    pattern: /Wave 0 exposes local health checks only/i,
    reason: 'stale Wave 0 security boundary disclaimer',
  },
]

export function collectMarkdownFiles(rootDir) {
  const results = []
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        walk(join(dir, entry.name))
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        results.push(join(dir, entry.name))
      }
    }
  }
  walk(rootDir)
  return results.sort()
}

export function stripFencedCodeBlocks(markdown) {
  const lines = markdown.split(/\r?\n/)
  const kept = []
  let fence = null
  for (const line of lines) {
    const openMatch = line.match(/^\s*(`{3,}|~{3,})/)
    if (fence === null) {
      if (openMatch) {
        fence = openMatch[1][0]
        kept.push('')
      } else {
        kept.push(line)
      }
    } else {
      const closeRe = new RegExp(`^\\s*${fence}{3,}\\s*$`)
      if (closeRe.test(line)) fence = null
      kept.push('')
    }
  }
  return kept.join('\n')
}

export function githubSlug(headingText) {
  const codeTokens = []
  const cleaned = headingText
    .replace(/`([^`]*)`/g, (_, code) => {
      const idx = codeTokens.push(code) - 1
      return `\u0000CODE${idx}\u0000`
    })
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*~]/g, '')
    .replace(/(^|\s)_+|_+($|\s)/g, '$1$2')
    .replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)])
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} _-]/gu, '')
    .replace(/ /g, '-')
  return cleaned
}

export function extractHeadingSlugs(markdown) {
  const text = stripFencedCodeBlocks(markdown)
  const slugs = new Set()
  const counts = new Map()
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)
    if (!match) continue
    const base = githubSlug(match[1])
    if (!base) continue
    const seen = counts.get(base) ?? 0
    counts.set(base, seen + 1)
    slugs.add(seen === 0 ? base : `${base}-${seen}`)
  }
  return slugs
}

export function extractRelativeLinks(markdown) {
  const prose = stripFencedCodeBlocks(markdown)
  const links = []
  const lines = prose.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    // Blank out inline code spans so code examples like `[x](y)` aren't parsed as links.
    const line = lines[i].replace(/`[^`]*`/g, match => ' '.repeat(match.length))
    const re = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g
    let match
    while ((match = re.exec(line)) !== null) {
      let target = match[1].trim()
      if (target.startsWith('<') && target.endsWith('>')) {
        target = target.slice(1, -1).trim()
      }
      if (!target || EXTERNAL_SCHEME_RE.test(target)) continue
      if (target.includes('<') || target.includes('>')) continue
      links.push({ target, line: i + 1 })
    }
  }
  return links
}

export function extractRootPnpmRunScripts(markdown) {
  const scripts = []
  const lines = markdown.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    // Skip workspace-filtered or subshell cd invocations.
    const re = /\bpnpm\s+run\s+([A-Za-z0-9:_-]+)/g
    let match
    while ((match = re.exec(line)) !== null) {
      const before = line.slice(0, match.index)
      if (/--filter\s+\S+\s*$/.test(before)) continue
      if (/\bcd\s+\S+\s*&&\s*$/.test(before)) continue
      scripts.push({ script: match[1], line: i + 1 })
    }
  }
  return scripts
}

export function parseMcpToolScopesFromSource(sourceText) {
  const blockMatch = sourceText.match(/MCP_TOOL_SCOPES\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\s*as const/)
  if (!blockMatch) {
    throw new Error('Could not locate MCP_TOOL_SCOPES in packages/contracts/src/mcp.ts')
  }
  const scopes = {}
  const entryRe = /([a-z0-9_]+)\s*:\s*'([^']+)'/g
  let match
  while ((match = entryRe.exec(blockMatch[1])) !== null) {
    scopes[match[1]] = match[2]
  }
  return scopes
}

export function parseMarkdownMcpTable(markdown, order) {
  const entries = {}
  for (const line of markdown.split(/\r?\n/)) {
    const match = line.match(/^\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|/)
    if (!match) continue
    const [, first, second] = match
    if (order === 'scope-tool') {
      if (!first.startsWith('glim:')) continue
      entries[second] = first
    } else {
      if (!second.startsWith('glim:')) continue
      entries[first] = second
    }
  }
  return entries
}

function compareToolMaps(expected, actual, docRelPath, errors) {
  for (const [tool, scope] of Object.entries(expected)) {
    if (!(tool in actual)) {
      errors.push(`${docRelPath}: missing MCP tool \`${tool}\` (expected scope \`${scope}\`)`)
    } else if (actual[tool] !== scope) {
      errors.push(`${docRelPath}: MCP tool \`${tool}\` documents scope \`${actual[tool]}\`, expected \`${scope}\``)
    }
  }
  for (const tool of Object.keys(actual)) {
    if (!(tool in expected)) {
      errors.push(`${docRelPath}: documents unknown MCP tool \`${tool}\` not present in MCP_TOOL_SCOPES`)
    }
  }
}

export function checkDocs(rootDir) {
  const resolvedRoot = resolve(rootDir)
  const errors = []
  const mdFiles = collectMarkdownFiles(resolvedRoot)
  const headingCache = new Map()

  const getHeadings = filePath => {
    if (!headingCache.has(filePath)) {
      headingCache.set(filePath, extractHeadingSlugs(readFileSync(filePath, 'utf8')))
    }
    return headingCache.get(filePath)
  }

  // Load root package.json scripts
  const pkgPath = join(resolvedRoot, 'package.json')
  const rootScripts = existsSync(pkgPath)
    ? new Set(Object.keys(JSON.parse(readFileSync(pkgPath, 'utf8')).scripts ?? {}))
    : new Set()

  // 1. Check links, heading anchors, root pnpm scripts, and OSS hygiene across all Markdown files
  for (const filePath of mdFiles) {
    const relPath = relative(resolvedRoot, filePath)
    const content = readFileSync(filePath, 'utf8')

    for (const { target, line } of extractRelativeLinks(content)) {
      const hashIndex = target.indexOf('#')
      const rawFilePart = hashIndex === -1 ? target : target.slice(0, hashIndex)
      const rawFragment = hashIndex === -1 ? '' : target.slice(hashIndex + 1)

      let targetPath = filePath
      if (rawFilePart) {
        let decodedPath = rawFilePart
        try {
          decodedPath = decodeURIComponent(rawFilePart)
        } catch {
          errors.push(`${relPath}:${line}: malformed URI in link (${target})`)
          continue
        }
        targetPath = resolve(dirname(filePath), decodedPath)
        const relToRoot = relative(resolvedRoot, targetPath)
        if (relToRoot.startsWith('..')) {
          errors.push(`${relPath}:${line}: link escapes repository root (${target})`)
          continue
        }
        if (!existsSync(targetPath)) {
          errors.push(`${relPath}:${line}: broken relative link (${target})`)
          continue
        }
      }

      if (rawFragment && targetPath.endsWith('.md') && statSync(targetPath).isFile()) {
        let fragment = rawFragment
        try {
          fragment = decodeURIComponent(rawFragment)
        } catch {
          errors.push(`${relPath}:${line}: malformed anchor in link (${target})`)
          continue
        }
        const headings = getHeadings(targetPath)
        if (!headings.has(fragment.toLowerCase())) {
          errors.push(`${relPath}:${line}: broken heading anchor #${fragment} in ${relative(resolvedRoot, targetPath)}`)
        }
      }
    }

    if (rootScripts.size > 0) {
      for (const { script, line } of extractRootPnpmRunScripts(content)) {
        if (!rootScripts.has(script)) {
          errors.push(`${relPath}:${line}: unknown root script \`pnpm run ${script}\``)
        }
      }
    }

    // Hygiene checks (skip CHANGELOG.md historical entries for stale-wave prose, still check local paths everywhere)
    const lines = content.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      if (LOCAL_PATH_RE.test(lines[i])) {
        errors.push(`${relPath}:${i + 1}: contains machine-local filesystem path`)
      }
      if (relPath !== 'CHANGELOG.md') {
        for (const { pattern, reason } of STALE_PATTERNS) {
          if (pattern.test(lines[i])) {
            errors.push(`${relPath}:${i + 1}: ${reason}`)
          }
        }
      }
    }
  }

  // 2. Check MCP tool & scope single-source-of-truth parity when contracts exist
  const mcpContractPath = join(resolvedRoot, 'packages/contracts/src/mcp.ts')
  if (existsSync(mcpContractPath)) {
    const expectedScopes = parseMcpToolScopesFromSource(readFileSync(mcpContractPath, 'utf8'))

    const mcpGuideRel = 'docs/mcp-guide.md'
    const mcpGuidePath = join(resolvedRoot, mcpGuideRel)
    if (!existsSync(mcpGuidePath)) {
      errors.push(`Missing required MCP guide: ${mcpGuideRel}`)
    } else {
      const documented = parseMarkdownMcpTable(readFileSync(mcpGuidePath, 'utf8'), 'scope-tool')
      compareToolMaps(expectedScopes, documented, mcpGuideRel, errors)
    }

    const mcpRefRel = 'packages/skill/references/mcp-tools.md'
    const mcpRefPath = join(resolvedRoot, mcpRefRel)
    if (!existsSync(mcpRefPath)) {
      errors.push(`Missing required MCP tool reference: ${mcpRefRel}`)
    } else {
      const documented = parseMarkdownMcpTable(readFileSync(mcpRefPath, 'utf8'), 'tool-scope')
      compareToolMaps(expectedScopes, documented, mcpRefRel, errors)
    }

    const skillRel = 'packages/skill/SKILL.md'
    const skillPath = join(resolvedRoot, skillRel)
    if (!existsSync(skillPath)) {
      errors.push(`Missing required official Agent Skill: ${skillRel}`)
    } else {
      const skillText = readFileSync(skillPath, 'utf8')
      for (const tool of Object.keys(expectedScopes)) {
        if (!skillText.includes(`\`${tool}\``)) {
          errors.push(`${skillRel}: missing reference to MCP tool \`${tool}\``)
        }
      }
    }
  }

  return { filesChecked: mdFiles.length, errors }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { filesChecked, errors } = checkDocs(process.cwd())
  if (errors.length > 0) {
    console.error(`Documentation check failed (${errors.length} issue${errors.length === 1 ? '' : 's'} across ${filesChecked} Markdown files):`)
    for (const err of errors) console.error(`  - ${err}`)
    process.exit(1)
  }
  console.log(`Documentation check passed: ${filesChecked} Markdown files verified (links, anchors, root scripts, MCP parity, OSS hygiene).`)
}
