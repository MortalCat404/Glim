import { readFileSync } from 'node:fs'
import { MCP_TOOL_SCHEMAS, MCP_TOOL_SCOPES, McpToolNameSchema } from '@glim/contracts'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const skill = read('SKILL.md')
const reference = read('references/mcp-tools.md')

it('has a discoverable two-field YAML header, OAuth setup and both workflows', () => {
  const header = /^---\nname: glim\ndescription: ([^\n:]+)\n---\n/.exec(skill)
  expect(header?.[1]).toMatch(/Glim.*MCP/)
  for (const marker of ['<APP_ORIGIN>/mcp', 'OAuth 2.1', 'PKCE', 'S256', 'references/mcp-tools.md',
    'PERSONAL_DRAFT', 'CONFIDENTIAL', 'EXTERNAL_INSPIRATION', 'excludeTechniqueIds', '// ref: glim #A-xxx',
    'idempotencyKey', 'VIDEO_GEN', 'IMAGE_GEN', 'CODE_AGENT', 'GENERAL_CHAT', 'COLLEAGUE']) {
    expect(skill).toContain(marker)
  }
})

it('matches every frozen tool, exact scope and all top-level input and output fields', () => {
  const rows = reference.split('\n').filter(row => row.startsWith('| `')).map(row =>
    row.split('|').slice(1, -1).map(cell => cell.trim().replaceAll('`', '')))
  expect(rows.map(row => row[0]).sort()).toEqual([...McpToolNameSchema.options].sort())
  for (const [raw, scope, input, output] of rows) {
    const tool = McpToolNameSchema.parse(raw)
    expect(scope).toEqual(MCP_TOOL_SCOPES[tool])
    expect(skill).toContain('`' + tool + '`')
    const schemas = MCP_TOOL_SCHEMAS[tool]
    for (const key of Object.keys(schemas.input.shape)) {
      if (['cursor', 'limit'].includes(key)) expect(input).toMatch(/page/i)
      else if (['motionCode', 'motionIdea', 'sourceUrl', 'uploadSessionId'].includes(key)) expect(reference).toContain(key)
      else expect(input).toContain(key)
    }
    for (const key of Object.keys(schemas.output.shape)) expect(output).toContain(key)
  }
  for (const code of ['ASSET_ARCHIVED', 'CONFIDENTIAL_BLOCKED', 'INSUFFICIENT_SCOPE']) expect(reference).toContain(code)
})

it('ships no host URLs, local paths, static credentials or embedded scripts', () => {
  for (const text of [skill, reference]) {
    expect(text).not.toMatch(/(?:https?|file|wss?):\/\/|localhost|127\.0\.0\.1|\.(internal|intranet|local)\b|\/Users\/|\/home\//i)
    expect(text).not.toMatch(/-----BEGIN .*?PRIVATE KEY|\b(?:sk-|ghp_|xox[baprs]-)[\w-]{10,}|Bearer\s+[\w.-]{8,}/i)
    expect(text).not.toMatch(/(?:api[_-]?key|access[_-]?token|password|secret)\s*[:=]|<script\b|javascript:|\/invite\/|\/reset-password\//i)
  }
})
