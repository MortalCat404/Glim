import { useQuery } from '@tanstack/react-query'
import { Activity, KeyRound, Plug } from 'lucide-react'
import { useState } from 'react'
import { PageHeader, PageShell } from '../../components/ui/PageShell.js'
import { useLocale } from '../../i18n/locale.js'
import { ActivityTable, CopyButton, Grants, QueryState } from './Access.js'
import { loadActivity } from './api.js'
import { useAgentCopy } from './copy.js'

export function clientSnippets(origin: string) {
  const url = origin + '/mcp'
  const json = (glim: object) => JSON.stringify({ mcpServers: { glim } }, null, 2)
  return {
    'Claude Code': { file: 'CLI', text: 'claude mcp add --transport http glim ' + url },
    'Codex CLI': { file: 'CLI', text: 'codex mcp add glim --url ' + url + ' --oauth-client-id glim-codex' },
    Cursor: { file: '.cursor/mcp.json', text: json({ url }) },
    'Gemini CLI': { file: 'settings.json', text: json({ httpUrl: url }) },
  }
}

function QuickConnect() {
  const c = useAgentCopy()
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const snippets = clientSnippets(origin)
  const [client, choose] = useState<keyof typeof snippets>('Claude Code')
  const selected = snippets[client]
  return <section className="access-card">
    <h2><Plug />{c.connect}</h2>
    <div className="access-row"><span className="access-muted">{c.endpoint}</span>
      <code>{origin}/mcp</code><CopyButton label={c.endpoint} value={origin + '/mcp'} /></div>
    <p className="access-muted">{c.instructions}</p>
    <div className="access-tabs" role="group" aria-label={c.client}>
      {(Object.keys(snippets) as (keyof typeof snippets)[]).map(name =>
        <button type="button" key={name} aria-pressed={name === client} onClick={() => choose(name)}>{name}</button>)}
    </div>
    <div className="access-snippet">
      <div className="access-row"><code>{selected.file}</code>
        <CopyButton key={client} label={client} value={selected.text} /></div>
      <pre><code>{selected.text}</code></pre>
    </div>
  </section>
}

export function AgentsPage() {
  const c = useAgentCopy()
  const { t } = useLocale()
  const activity = useQuery({
    queryKey: ['agents', 'activity'], queryFn: ({ signal }) => loadActivity(signal), retry: false, gcTime: 0,
  })
  return <PageShell className="access-page">
    <PageHeader title={t('agents')} />
    <QuickConnect />
    <section className="access-card"><h2><KeyRound />{c.grants}</h2><Grants /></section>
    <section className="access-card">
      <h2><Activity />{c.activity}</h2>
      {!activity.isError && activity.data?.length ? <ActivityTable rows={activity.data} /> : <QueryState query={activity} />}
    </section>
  </PageShell>
}
