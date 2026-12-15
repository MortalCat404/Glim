import type { UserDto } from '@glim/contracts'
import { Link } from '@tanstack/react-router'
import { AlertTriangle, BookOpen, Check, FileEdit, KeyRound, RefreshCw, ShieldCheck, Terminal, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { useLocale } from '../../i18n/locale.js'
import { AuthLayout } from '../../layouts/AuthLayout.js'
import { ApiClientError, authApi } from '../../lib/api-client.js'
import {
  isAllowedOAuthRedirect, parseConsentQuery, type ConsentScope,
} from './oauth-consent.js'
import './oauth-consent.css'

const copy = {
  'zh-CN': {
    title: '授权外部 Agent 访问拾灵',
    intro: '请核对下方客户端与权限范围后再批准连接。',
    loading: '正在校验授权请求…',
    account: '当前登录账号',
    switchAccount: '切换账号',
    client: '申请接入的客户端',
    clientId: '客户端标识',
    callback: '本机回调地址',
    scopesTitle: '请求的访问权限',
    scopesHint: '至少保留一项拾灵功能权限，可按需取消不需要的选项。',
    scopeNeedOne: '请至少选择一项拾灵访问权限（读取、引用或收件箱）。',
    guardrail: '安全边界：保密素材（CONFIDENTIAL）与未解禁项目空间永远不会暴露给 MCP Agent；你可以随时在「Agent 授权」页面一键立即吊销本次授权。',
    approve: '批准授权',
    approving: '正在完成授权…',
    deny: '拒绝',
    denying: '正在拒绝…',
    invalidTitle: '授权请求无效',
    invalidBody: '缺少有效的 OAuth 签名参数或回调地址不符合本机回环安全策略，请从 MCP 客户端重新发起连接。',
    expiredTitle: '授权链接已过期',
    expiredBody: '本次 OAuth 授权请求已超时失效，请返回 MCP 客户端重新发起登录。',
    unknownClientTitle: '未登记的 MCP 客户端',
    unknownClientBody: '该客户端标识尚未由团队管理员预先登记，拾灵拒绝未知客户端接入。',
    submitError: '授权操作未完成，请返回客户端重试。',
    backHome: '返回工作区',
    scopeLabels: {
      'glim:read': ['读取团队公开库与技法词表', '检索非保密的团队公开素材、查阅技法对比与编译参考提示词。'],
      'glim:cite': ['登记引用记录', '在 Agent 实际采用参考后以幂等键记录一次引用。'],
      'glim:inbox:write': ['写入本人收件箱草稿', '仅限保存个人非保密草稿与添加待确认的标注建议，无法直接发布到团队库。'],
      offline_access: ['保持连接（刷新令牌）', '允许客户端在后台续期连接；令牌重放会自动吊销整份授权。'],
    },
  },
  en: {
    title: 'Authorize agent access',
    intro: 'Review the client and requested permissions before approving.',
    loading: 'Verifying authorization request…',
    account: 'Signed in as',
    switchAccount: 'Switch account',
    client: 'Requesting client',
    clientId: 'Client ID',
    callback: 'Loopback callback',
    scopesTitle: 'Requested permissions',
    scopesHint: 'Keep at least one Glim permission selected. Uncheck anything you do not need.',
    scopeNeedOne: 'Select at least one Glim scope (read, cite, or inbox write).',
    guardrail: 'Security boundary: CONFIDENTIAL assets and embargoed project spaces are never exposed to MCP agents. You can revoke this grant immediately in one click under Agent Grants.',
    approve: 'Approve access',
    approving: 'Authorizing…',
    deny: 'Deny',
    denying: 'Denying…',
    invalidTitle: 'Invalid authorization request',
    invalidBody: 'Required OAuth parameters are missing or the callback does not satisfy Glim loopback policy. Restart sign-in from your MCP client.',
    expiredTitle: 'Authorization link expired',
    expiredBody: 'This OAuth authorization request has timed out. Restart sign-in from your MCP client.',
    unknownClientTitle: 'Unregistered MCP client',
    unknownClientBody: 'This client ID has not been provisioned by your workspace administrator. Glim does not allow unknown clients.',
    submitError: 'Could not complete authorization. Return to your client and try again.',
    backHome: 'Back to workspace',
    scopeLabels: {
      'glim:read': ['Read public library & taxonomy', 'Search active, non-confidential team references, inspect techniques, and compile prompts.'],
      'glim:cite': ['Record citations', 'Record idempotent citations when the agent uses a reference.'],
      'glim:inbox:write': ['Write to your personal inbox', 'Save non-confidential personal drafts and suggest annotations for your review. Cannot publish to the team library.'],
      offline_access: ['Stay connected (refresh token)', 'Allow background token refresh. Any token replay revokes the entire grant immediately.'],
    },
  },
} as const

const scopeIcons: Record<ConsentScope, typeof BookOpen> = {
  'glim:read': BookOpen,
  'glim:cite': Check,
  'glim:inbox:write': FileEdit,
  offline_access: RefreshCw,
}

interface ClientInfo {
  clientId: string
  name: string
}

export function OAuthConsentPage({ initialSearch }: { initialSearch?: string }) {
  const { locale } = useLocale()
  const c = copy[locale]
  const search = initialSearch ?? (typeof window === 'undefined' ? '' : window.location.search)
  const parsed = useMemo(() => parseConsentQuery(search), [search])

  const [user, setUser] = useState<UserDto | null>(null)
  const [clientInfo, setClientInfo] = useState<ClientInfo | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'unknown_client' | 'error'>('loading')
  const [selected, setSelected] = useState<ConsentScope[]>(() => (parsed.ok ? parsed.data.scopes : []))
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    if (!parsed.ok) return
    setSelected(parsed.data.scopes)
  }, [parsed])

  useEffect(() => {
    if (!parsed.ok || typeof window === 'undefined') return
    const controller = new AbortController()
    const clientId = parsed.data.clientId
    async function load() {
      try {
        const me = await authApi.me(controller.signal)
        if (controller.signal.aborted) return
        setUser(me)
        const res = await fetch(`/api/v1/oauth/clients/${encodeURIComponent(clientId)}`, {
          credentials: 'same-origin', cache: 'no-store', redirect: 'error',
          referrerPolicy: 'no-referrer', signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (res.status === 404) {
          setStatus('unknown_client')
          return
        }
        if (!res.ok) {
          setStatus('error')
          return
        }
        const info = await res.json() as ClientInfo
        setClientInfo(info)
        setStatus('ready')
      } catch (cause) {
        if (controller.signal.aborted) return
        if (cause instanceof ApiClientError && (cause.status === 401 || cause.status === 403)) {
          const next = `/oauth/consent${window.location.search}`
          window.location.assign(`/login?next=${encodeURIComponent(next)}`)
          return
        }
        setStatus('error')
      }
    }
    void load()
    return () => controller.abort()
  }, [parsed])

  const hasGlimScope = selected.some(scope => scope !== 'offline_access')

  function toggleScope(scope: ConsentScope) {
    setErrorMessage('')
    setSelected(current =>
      current.includes(scope) ? current.filter(item => item !== scope) : [...current, scope],
    )
  }

  async function decide(accept: boolean) {
    if (!parsed.ok || busy) return
    if (accept && !hasGlimScope) {
      setErrorMessage(c.scopeNeedOne)
      return
    }
    setBusy(accept ? 'approve' : 'deny')
    setErrorMessage('')
    try {
      const response = await fetch('/api/auth/oauth2/consent', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accept,
          oauth_query: parsed.data.rawQuery,
          ...(accept ? { scope: selected.join(' ') } : {}),
        }),
      })
      const payload = await response.json().catch(() => null) as { url?: unknown } | null
      if (!response.ok || typeof payload?.url !== 'string'
        || !isAllowedOAuthRedirect(payload.url, parsed.data.redirectUri)) {
        setErrorMessage(c.submitError)
        setBusy(null)
        return
      }
      window.location.assign(payload.url)
    } catch {
      setErrorMessage(c.submitError)
      setBusy(null)
    }
  }

  if (!parsed.ok) {
    const expired = parsed.reason === 'expired'
    return (
      <AuthLayout>
        <div className="consent-state">
          <div className="consent-state-icon"><AlertTriangle /></div>
          <h1>{expired ? c.expiredTitle : c.invalidTitle}</h1>
          <p className="text-secondary">{expired ? c.expiredBody : c.invalidBody}</p>
          <Link to="/discover" className="btn secondary">{c.backHome}</Link>
        </div>
      </AuthLayout>
    )
  }

  if (status === 'loading') {
    return (
      <AuthLayout>
        <div className="consent-state">
          <div className="consent-state-icon"><KeyRound /></div>
          <h1>{c.title}</h1>
          <p role="status" className="text-secondary">{c.loading}</p>
        </div>
      </AuthLayout>
    )
  }

  if (status === 'unknown_client' || status === 'error') {
    const unknown = status === 'unknown_client'
    return (
      <AuthLayout>
        <div className="consent-state">
          <div className="consent-state-icon"><AlertTriangle /></div>
          <h1>{unknown ? c.unknownClientTitle : c.invalidTitle}</h1>
          <p className="text-secondary">{unknown ? c.unknownClientBody : c.submitError}</p>
          <Link to="/discover" className="btn secondary">{c.backHome}</Link>
        </div>
      </AuthLayout>
    )
  }

  const switchHref = `/login?next=${encodeURIComponent(`/oauth/consent?${parsed.data.rawQuery}`)}`
  return (
    <AuthLayout>
      <div className="consent-head">
        <h1>{c.title}</h1>
        <p className="mt-1 text-secondary">{c.intro}</p>
      </div>

      <section className="consent-client" aria-label={c.client}>
        <div className="consent-client-badge" aria-hidden="true"><Terminal /></div>
        <div className="consent-client-meta">
          <strong>{clientInfo?.name ?? parsed.data.clientId}</strong>
          <dl className="consent-kv">
            <div><dt>{c.clientId}</dt><dd><code>{parsed.data.clientId}</code></dd></div>
            <div><dt>{c.callback}</dt><dd><code>{parsed.data.callbackDisplay}</code></dd></div>
          </dl>
        </div>
      </section>

      {user && (
        <div className="consent-account">
          <span>{c.account} · <strong>{user.name}</strong> ({user.email})</span>
          <a href={switchHref} className="consent-switch">{c.switchAccount}</a>
        </div>
      )}

      <fieldset className="consent-scopes">
        <legend>{c.scopesTitle}</legend>
        <p className="consent-scopes-hint">{c.scopesHint}</p>
        <div className="consent-scope-list">
          {parsed.data.scopes.map(scope => {
            const Icon = scopeIcons[scope]
            const [label, desc] = c.scopeLabels[scope]
            const checked = selected.includes(scope)
            return (
              <label key={scope} className="consent-scope-row" data-checked={checked}>
                <input type="checkbox" checked={checked} disabled={busy !== null}
                  onChange={() => toggleScope(scope)} />
                <span className="consent-scope-icon" aria-hidden="true"><Icon /></span>
                <span className="consent-scope-copy">
                  <strong>{label} <code>{scope}</code></strong>
                  <small>{desc}</small>
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>

      <div className="consent-guardrail" role="note">
        <ShieldCheck aria-hidden="true" />
        <p>{c.guardrail}</p>
      </div>

      {errorMessage && <p className="error" role="alert">{errorMessage}</p>}

      <div className="consent-actions">
        <Button type="button" variant="secondary" disabled={busy !== null} onClick={() => void decide(false)}>
          <X />{busy === 'deny' ? c.denying : c.deny}
        </Button>
        <Button type="button" variant="primary" disabled={busy !== null || !hasGlimScope}
          onClick={() => void decide(true)}>
          <Check />{busy === 'approve' ? c.approving : c.approve}
        </Button>
      </div>
    </AuthLayout>
  )
}
