import { AiEngineModeSchema, type AiEngineSettingsDto } from '@glim/contracts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Cpu, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Badge } from '../../components/ui/Badge.js'
import { Button } from '../../components/ui/Button.js'
import { Select } from '../../components/ui/Select.js'
import { useLocale } from '../../i18n/locale.js'
import { ApiClientError } from '../../lib/api-client.js'
import { QueryState } from '../agents/Access.js'
import { adminApi, settingsUpdate } from './api.js'
import { useAdminCopy } from './copy.js'

function aiError(error: unknown) {
  if (error instanceof Error && error.message === 'ENCRYPTION_KEY_MISSING') return 'encryption'
  if (error instanceof Error && error.message === 'INVALID_SETTINGS') return 'validation'
  if (error instanceof ApiClientError) {
    if (error.code === 'SSRF_BLOCKED') return 'blocked'
    if (error.code === 'VALIDATION_ERROR') return 'validation'
    if (error.code === 'INTERNAL_ERROR') return 'internal'
  }
  return 'failed'
}

const key = ['admin', 'ai'] as const

export function AiEngine() {
  const [saved, setSaved] = useState(false)
  const query = useQuery({
    queryKey: key, queryFn: ({ signal }) => adminApi.ai(signal), retry: false, gcTime: 0,
  })
  if (query.isError || !query.data) return <QueryState query={query} />
  return <EngineForm settings={query.data} key={JSON.stringify(query.data)} saved={saved} onSaved={setSaved} />
}

export function EngineForm({ settings, saved, onSaved }: {
  settings: AiEngineSettingsDto; saved?: boolean; onSaved?: (value: boolean) => void
}) {
  const c = useAdminCopy()
  const { t } = useLocale()
  const client = useQueryClient()
  const [mode, setMode] = useState(settings.mode)
  const [clear, setClear] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ReturnType<typeof aiError> | 'baseUrl' | 'DISABLED'>()
  const [connection, setConnection] = useState<Awaited<ReturnType<typeof adminApi.testConnection>>>()
  const [result, setResult] = useState<Awaited<ReturnType<typeof adminApi.backfill>>>()
  const disabled = mode === 'DISABLED'
  const canRun = !disabled && settings.mode === mode && !dirty && !busy

  function edit() {
    setConnection(undefined)
    setDirty(true)
    setError(undefined)
    onSaved?.(false)
    setResult(undefined)
  }
  async function testConnection(form: HTMLFormElement) {
    if (mode === 'DISABLED' || busy) return
    setBusy(true)
    setConnection(undefined)
    setError(undefined)
    try { setConnection(await adminApi.testConnection(mode, new FormData(form))) }
    catch (err) { setError(aiError(err)) }
    finally { setBusy(false) }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    // Keep the key out of React state, query data and mutation variables.
    let update
    try { update = settingsUpdate(mode, new FormData(form)) } catch { return setError('baseUrl') }
    setBusy(true)
    setConnection(undefined)
    setError(undefined)
    try {
      await client.cancelQueries({ queryKey: key })
      const next = await adminApi.updateAi(update)
      form.reset()
      setClear(false)
      setDirty(false)
      onSaved?.(true)
      client.setQueryData(key, next)
    } catch (err) { setError(aiError(err)) }
    finally { setBusy(false) }
  }

  async function backfill() {
    if (!canRun) return
    setBusy(true)
    setResult(undefined)
    setError(undefined)
    try { setResult(await adminApi.backfill()) }
    catch (err) {
      if (err instanceof ApiClientError && err.code === 'AI_ENGINE_DISABLED') {
        setError('DISABLED')
        void client.invalidateQueries({ queryKey: key })
      } else setError(aiError(err))
    } finally { setBusy(false) }
  }

  return <section className="access-card">
    <h2><Cpu />{c.settings}</h2>
    <aside className="admin-privacy" data-disabled-mode={disabled}>
      <ShieldCheck /><div><strong>{c.confidential}</strong><p>{c.policy}</p></div>
    </aside>
    <form onSubmit={save} onChange={edit} method="post" autoComplete="off">
      <fieldset className="admin-engine" disabled={busy}>
        <label className="field">{c.mode}
          <Select name="mode" value={mode} disabled={busy} onChange={e => {
            setMode(AiEngineModeSchema.parse(e.target.value))
            setClear(false)
            edit()
          }}>
            {AiEngineModeSchema.options.map(value => <option key={value} value={value}>{c[value]}</option>)}
          </Select>
        </label>
        {disabled ? <p className="access-muted">{c.native}</p> : <>
          <div className="admin-form">
            <label className="field">{c.endpoint}
              <input type="url" name="endpoint" className="input" required defaultValue={settings.endpoint ?? ''} />
            </label>
            <label className="field">{c.model}
              <input className="input" name="model" required defaultValue={settings.model ?? ''} />
            </label>
          </div>
          <div className="admin-form">
            <label className="field">{c.key}
              <input key={mode + String(clear)} className="input" type="password" name="apiKey" autoComplete="new-password"
                disabled={clear} placeholder={settings.hasApiKey ? c.retain : ''} />
            </label>
            {settings.hasApiKey && <div className="access-row">
              <Badge tone="active">{c.configured}</Badge>
              <label><input type="checkbox" name="clearKey" checked={clear}
                onChange={e => setClear(e.target.checked)} /> {c.clear}</label>
            </div>}
          </div>
          <div className="admin-form">
            <label className="field">{c.frames}
              <input type="number" required className="input" name="maxFrames" min="1" max="16" step="1"
                defaultValue={settings.maxFrames} />
            </label>
            <label className="field">{c.confidence}
              <input type="number" required className="input" name="minConfidence" min="0.1" max="1" step="any"
                defaultValue={settings.minConfidence} />
            </label>
          </div>
        </>}
        <div className="access-row">
          <Button type="submit" variant="primary" disabled={busy || !dirty}>{c.save}</Button>
          {!disabled && <Button type="button" disabled={busy}
            onClick={event => void testConnection(event.currentTarget.form!)}>{c.test}</Button>}
          {connection && <span role="status" className={connection.ok ? '' : 'error'}>
            {connection.ok ? c.connected : connection.errorCode === 'TIMEOUT' ? c.timeout : c.provider}
            {connection.status && ` · HTTP ${connection.status}`} · {connection.latencyMs} ms
          </span>}
          {clear && <small className="access-muted">{c.reuse}</small>}
          {saved && <span role="status">{c.saved}</span>}
        </div>
      </fieldset>
    </form>
    {error && <p role="alert" className="error">
      {error === 'failed' ? t('request_failed') : c[error]}
    </p>}
    <div className="access-row admin-backfill">
      <Button disabled={!canRun} onClick={() => void backfill()}>{c.backfill}</Button>
      {disabled && <span className="access-muted">{c.enableFirst}</span>}
      {!disabled && dirty && <span className="access-muted">{c.saveFirst}</span>}
      {result && <span role="status">{c.queued} {result.queuedCount} · {c.skipped} {result.skippedConfidentialCount}</span>}
    </div>
  </section>
}
