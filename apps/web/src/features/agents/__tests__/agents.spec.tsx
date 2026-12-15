import { randomUUID } from 'node:crypto'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import { copyTextWithFallback } from '../../detail/index.js'
import { AgentsPage, clientSnippets } from '../AgentsPage.js'
import { loadActivity, loadGrants, revokeGrant } from '../api.js'

const origin = 'https://app.example.org'
const grant = {
  id: randomUUID(), userId: 'member', clientId: 'client', clientName: 'Design assistant',
  scopes: ['glim:read', 'glim:cite', 'glim:inbox:write'], createdAt: new Date().toISOString(),
  expiresAt: null, lastUsedAt: null, revokedAt: null, allowConfidentialRead: false,
}

describe('Agent self-service', () => {
  it('provides copyable remote MCP snippets and manual fallback on clipboard denial', async () => {
    const snippets = clientSnippets(origin)
    const url = origin + '/mcp'
    expect(snippets['Claude Code'].text).toBe('claude mcp add --transport http glim ' + url)
    expect(snippets['Codex CLI'].text).toBe('codex mcp add glim --url ' + url + ' --oauth-client-id glim-codex')
    expect(JSON.parse(snippets.Cursor.text)).toEqual({ mcpServers: { glim: { url } } })
    expect(JSON.parse(snippets['Gemini CLI'].text)).toEqual({ mcpServers: { glim: { httpUrl: url } } })
    const writeText = vi.fn(async (_value: string) => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const manual = vi.fn()
    for (const { text } of Object.values(snippets)) {
      expect(await copyTextWithFallback(text, manual)).toBe(true)
      expect(writeText).toHaveBeenLastCalledWith(text)
    }
    expect(manual).not.toHaveBeenCalled()
    writeText.mockRejectedValueOnce(new Error('Denied'))
    expect(await copyTextWithFallback(snippets.Cursor.text, manual)).toBe(false)
    expect(manual).toHaveBeenCalledWith(snippets.Cursor.text)
  })

  it('lists personal grants and recent calls and posts a cookie-authenticated revoke', async () => {
    vi.stubGlobal('window', { location: { origin } })
    vi.stubGlobal('localStorage', { getItem: () => 'en' })
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'POST') return new Response(null, { status: 204 })
      if (url === '/api/v1/agent-grants') return Response.json([grant, {
        ...grant, id: randomUUID(), clientName: 'Former client', revokedAt: grant.createdAt,
      }])
      if (url === '/api/v1/agents/activity?limit=20') return Response.json({ items: [
        { id: randomUUID(), requestId: 'r', createdAt: grant.createdAt, action: 'MCP_TOOL_CALL',
          actorType: 'mcp', tool: 'search_assets', outcome: 'DENIED', resourceType: 'ASSET', errorCode: 'FORBIDDEN' },
      ] })
      throw new Error('Unexpected endpoint')
    })
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal
    const client = new QueryClient()
    client.setQueryData(['grants', 'self'], await loadGrants(false, signal))
    client.setQueryData(['agents', 'activity'], await loadActivity(signal))
    const html = renderToStaticMarkup(<LocaleProvider>
      <QueryClientProvider client={client}><AgentsPage /></QueryClientProvider>
    </LocaleProvider>)
    for (const value of [origin + '/mcp', 'OAuth 2.1', 'PKCE S256', grant.clientName, ...grant.scopes,
      'Revoked', 'search_assets', 'Denied', 'FORBIDDEN']) expect(html).toContain(value)
    expect(html).toContain('Revoke Design assistant')
    expect(html).not.toContain('Revoke Former client')
    await revokeGrant(grant.id)
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/agent-grants/' + grant.id + '/revoke',
      expect.objectContaining({ method: 'POST', credentials: 'same-origin', cache: 'no-store' }))
    client.clear()
  })
})
