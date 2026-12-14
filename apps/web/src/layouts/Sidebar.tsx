import type { UserRole } from '@glim/contracts'
import { Link } from '@tanstack/react-router'
import { Box, PanelLeft, X } from 'lucide-react'
import { validateSandboxOrigin } from '../components/sandbox/sandbox-config.js'
import { BrandMark } from '../components/ui/BrandMark.js'
import { Button } from '../components/ui/Button.js'
import { Tooltip } from '../components/ui/Tooltip.js'
import { useLocale } from '../i18n/locale.js'
import { navigation } from './navigation.js'

interface SidebarProps {
  role: UserRole
  mode: 'full' | 'rail' | 'drawer'
  onToggle: () => void
  onNavigate: () => void
}

function SandboxStatus({ rail }: { rail: boolean }) {
  const { t } = useLocale()
  const config = validateSandboxOrigin(window.location.origin, import.meta.env.VITE_SANDBOX_ORIGIN)
  const status = t(config.enabled ? 'sandbox_enabled' : 'sandbox_disabled')
  return (
    <Tooltip label={config.enabled ? status : t('sandbox_hint')} side="right">
      <div className="sandbox-status" tabIndex={0} role="status" data-enabled={config.enabled} aria-label={status}>
        <Box />{!rail && status}
      </div>
    </Tooltip>
  )
}

export function Sidebar({ mode, role, onToggle, onNavigate }: SidebarProps) {
  const { t } = useLocale()
  const rail = mode === 'rail'
  const toggle = t(rail ? 'expand_sidebar' : 'collapse_sidebar')
  return (
    <aside className="sidebar" data-mode={mode}>
      <div className="sidebar-head">
        <Link to="/discover" onClick={onNavigate}><BrandMark iconOnly={rail} /></Link>
        <Tooltip side="right" label={<>{toggle} <kbd>[</kbd></>}>
          <Button size="icon" variant="ghost" onClick={onToggle} aria-label={toggle} aria-keyshortcuts="[">
            {mode === 'drawer' ? <X /> : <PanelLeft />}
          </Button>
        </Tooltip>
      </div>
      <nav aria-label={t('navigation')} className="sidebar-nav">
        {navigation(role).map(({ title, links }) => (
          <div className="nav-group" key={title ?? 'primary'}>
            {title && <h2>{t(title)}</h2>}
            {links.map(({ to, label, icon: Icon, search }) => {
              const link = (
                <Link key={label} to={to} search={search ?? {}} activeOptions={{ exact: true }}
                  className="nav-link" onClick={onNavigate} aria-label={t(label)}
                  data-media={search?.media} data-domain={search?.domain}>
                  {!rail && search?.domain ? <span className="domain-dot" /> : <Icon />}
                  {!rail && t(label)}
                </Link>
              )
              return rail ? <Tooltip key={label} side="right" label={t(label)}>{link}</Tooltip> : link
            })}
          </div>
        ))}
      </nav>
      <div className="sidebar-foot"><SandboxStatus rail={rail} /></div>
    </aside>
  )
}
