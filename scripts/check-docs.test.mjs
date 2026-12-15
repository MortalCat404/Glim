import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  checkDocs,
  extractHeadingSlugs,
  extractRelativeLinks,
  extractRootPnpmRunScripts,
  githubSlug,
  parseMarkdownMcpTable,
  parseMcpToolScopesFromSource,
} from './check-docs.mjs'

function withTempRepo(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'glim-check-docs-'))
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = join(dir, rel)
      mkdirSync(join(full, '..'), { recursive: true })
      writeFileSync(full, content, 'utf8')
    }
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('githubSlug preserves Unicode CJK and normalizes ASCII headings', () => {
  assert.equal(githubSlug('中文速查'), '中文速查')
  assert.equal(githubSlug('Configure your client'), 'configure-your-client')
  assert.equal(githubSlug('1. First five minutes: Capture → Triage'), '1-first-five-minutes-capture--triage')
  assert.equal(githubSlug('`MCP_TOOL_SCOPES` & [Links](README.md)'), 'mcp_tool_scopes--links')
})

test('extractRelativeLinks ignores code blocks, inline code, and external URLs', () => {
  const md = [
    '[Good](docs/guide.md#intro)',
    '[Web](https://example.com)',
    '`[Ignored](missing.md)`',
    '```md',
    '[Also ignored](missing-fence.md)',
    '```',
    '![Shot](docs/assets/shot.png)',
  ].join('\n')
  assert.deepEqual(extractRelativeLinks(md), [
    { target: 'docs/guide.md#intro', line: 1 },
    { target: 'docs/assets/shot.png', line: 7 },
  ])
})

test('extractRootPnpmRunScripts skips workspace-filtered and subshell commands', () => {
  const md = [
    'pnpm run check:docs',
    'pnpm --filter @glim/db run db:seed',
    '(cd packages/db && pnpm run db:seed)',
    'pnpm run build',
  ].join('\n')
  assert.deepEqual(extractRootPnpmRunScripts(md), [
    { script: 'check:docs', line: 1 },
    { script: 'build', line: 4 },
  ])
})

test('extractHeadingSlugs handles duplicate headings', () => {
  const slugs = extractHeadingSlugs('# Setup\n## Setup\n## Setup\n')
  assert.ok(slugs.has('setup'))
  assert.ok(slugs.has('setup-1'))
  assert.ok(slugs.has('setup-2'))
})

test('parseMcpToolScopesFromSource and parseMarkdownMcpTable extract exact tool scopes', () => {
  const src = `export const MCP_TOOL_SCOPES = Object.freeze({\n  search_assets: 'glim:read',\n  record_citation: 'glim:cite',\n} as const satisfies Record<McpToolName, McpScope>)`
  assert.deepEqual(parseMcpToolScopesFromSource(src), {
    search_assets: 'glim:read',
    record_citation: 'glim:cite',
  })

  const guide = '| `glim:read` | `search_assets` | Find |\n| `glim:cite` | `record_citation` | Cite |\n'
  assert.deepEqual(parseMarkdownMcpTable(guide, 'scope-tool'), {
    search_assets: 'glim:read',
    record_citation: 'glim:cite',
  })
})

test('checkDocs passes on a consistent repository fixture', () => {
  const result = withTempRepo(
    {
      'package.json': JSON.stringify({ scripts: { build: 'turbo run build', 'check:docs': 'node scripts/check-docs.mjs' } }),
      'README.md': '# Glim\n[Guide](docs/guide.md#中文速查)\n```sh\npnpm run build\n```\n',
      'docs/guide.md': '# Guide\n## 中文速查\nBack to [README](../README.md).\n',
      'packages/contracts/src/mcp.ts': `export const MCP_TOOL_SCOPES = Object.freeze({\n  search_assets: 'glim:read',\n} as const satisfies Record<McpToolName, McpScope>)\n`,
      'docs/mcp-guide.md': '| Scope | Tool | Purpose |\n| --- | --- | --- |\n| `glim:read` | `search_assets` | Find |\n',
      'packages/skill/references/mcp-tools.md': '| Tool | Required scope | Input |\n| --- | --- | --- |\n| `search_assets` | `glim:read` | Page |\n',
      'packages/skill/SKILL.md': 'Call `search_assets` first.\n',
    },
    dir => checkDocs(dir),
  )
  assert.deepEqual(result.errors, [])
  assert.equal(result.filesChecked, 5)
})

test('checkDocs catches broken links, bad anchors, unknown scripts, MCP drift, and local paths', () => {
  const result = withTempRepo(
    {
      'package.json': JSON.stringify({ scripts: { build: 'turbo run build' } }),
      'README.md': [
        '[Broken](docs/nope.md)',
        '[Bad anchor](docs/guide.md#missing-anchor)',
        'Run `pnpm run nonexistent:cmd`',
        `Local leak: ${['', 'Users', 'alice', 'secret'].join('/')}`,
        'Wave 0 exposes local health checks only.',
      ].join('\n'),
      'docs/guide.md': '# Real Heading\n',
      'packages/contracts/src/mcp.ts': `export const MCP_TOOL_SCOPES = Object.freeze({\n  search_assets: 'glim:read',\n  record_citation: 'glim:cite',\n} as const satisfies Record<McpToolName, McpScope>)\n`,
      'docs/mcp-guide.md': '| `glim:read` | `search_assets` | Find |\n',
      'packages/skill/references/mcp-tools.md': '| `search_assets` | `glim:cite` | Wrong scope |\n| `record_citation` | `glim:cite` | Ok |\n',
      'packages/skill/SKILL.md': 'Only mentions `search_assets`.\n',
    },
    dir => checkDocs(dir),
  )

  assert.ok(result.errors.some(e => e.includes('broken relative link (docs/nope.md)')))
  assert.ok(result.errors.some(e => e.includes('broken heading anchor #missing-anchor')))
  assert.ok(result.errors.some(e => e.includes('unknown root script `pnpm run nonexistent:cmd`')))
  assert.ok(result.errors.some(e => e.includes('machine-local filesystem path')))
  assert.ok(result.errors.some(e => e.includes('stale Wave 0 security boundary disclaimer')))
  assert.ok(result.errors.some(e => e.includes('docs/mcp-guide.md: missing MCP tool `record_citation`')))
  assert.ok(result.errors.some(e => e.includes('packages/skill/references/mcp-tools.md: MCP tool `search_assets` documents scope `glim:cite`, expected `glim:read`')))
  assert.ok(result.errors.some(e => e.includes('packages/skill/SKILL.md: missing reference to MCP tool `record_citation`')))
})
