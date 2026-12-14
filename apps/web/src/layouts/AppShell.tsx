import type { UserDto, UserRole } from '@glim/contracts'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Dialog } from '../components/ui/Dialog.js'
import { Input } from '../components/ui/Input.js'
import { useLocale } from '../i18n/locale.js'
import { navigation } from './navigation.js'
import { Sidebar } from './Sidebar.js'
import { Topbar, type Panel } from './Topbar.js'

const mobileQuery = '(max-width: 680px)'
const railQuery = '(max-width: 1080px)'
function viewport() {
  if (window.matchMedia(mobileQuery).matches) return 'mobile'
  return window.matchMedia(railQuery).matches ? 'rail' : 'full'
}
function onResize(update: () => void) {
  const lists = [mobileQuery, railQuery].map(query => window.matchMedia(query))
  for (const list of lists) list.addEventListener('change', update)
  return () => { for (const list of lists) list.removeEventListener('change', update) }
}

function SearchPanel({ role, close }: { role: UserRole; close: () => void }) {
  const { t } = useLocale()
  const [term, setTerm] = useState('')
  const links = navigation(role).flatMap(group => group.links).filter(({ label }) =>
    t(label).toLowerCase().includes(term.trim().toLowerCase()))
  return (
    <>
      <Input type="search" aria-label={t('search')} placeholder={t('search_pages')} onValueChange={setTerm} />
      <div className="search-results">
        {links.map(({ to, icon: Icon, label, search }) => (
          <Link key={label} to={to} search={search ?? {}} onClick={close} className="menu-item">
            <Icon />{t(label)}
          </Link>
        ))}
        {!links.length && <p className="p-3 text-secondary" role="status">{t('no_results')}</p>}
      </div>
    </>
  )
}

export function AppShell({ user, children }: { user: UserDto; children: ReactNode }) {
  const { t } = useLocale()
  const screen = useSyncExternalStore(onResize, viewport, () => 'full' as const)
  const [collapsed, setCollapsed] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const searchPanel = useRef<HTMLDivElement>(null)
  const mode = screen === 'full' && collapsed ? 'rail' : screen
  const close = () => setPanel(null)
  useEffect(() => { setPanel(current => current === 'drawer' ? null : current) }, [screen])

  function toggle() {
    if (screen === 'full') setCollapsed(value => !value)
    else setPanel(current => current === 'drawer' ? null : 'drawer')
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return
      if ([document.activeElement, ...event.composedPath()].some(node => node instanceof HTMLElement
        && (node.matches('input, textarea, select') || node.isContentEditable))) return
      if (panel && panel !== 'drawer') return
      const key = event.key.toLowerCase()
      if (!event.metaKey && !event.ctrlKey) {
        if (key === '[') toggle()
        else if (key === 'b' && !panel) setPanel('basket')
        else return
      } else if (!panel && (key === 'k' || key === 'v')) {
        setPanel(key === 'k' ? 'search' : 'capture')
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen, panel])

  return (
    <div className="app-shell" data-mode={mode}>
      {mode !== 'mobile' && <Sidebar role={user.role} mode={mode} onToggle={toggle} onNavigate={close} />}
      <div className="workspace">
        <Topbar user={user} mobile={mode === 'mobile'} open={setPanel} />
        <main>{children}</main>
      </div>
      <Dialog open={panel === 'drawer'} title={t('navigation')} drawer onClose={close}>
        <Sidebar role={user.role} mode="drawer" onToggle={close} onNavigate={close} />
      </Dialog>
      <Dialog open={panel === 'search'} title={t('search')} onClose={close}
        initialFocus={() => searchPanel.current?.querySelector('input')}>
        <div ref={searchPanel}><SearchPanel role={user.role} close={close} /></div>
      </Dialog>
      {(['capture', 'basket'] as const).map(action => (
        <Dialog key={action} open={panel === action} title={t(action)} onClose={close}>
          <p className="text-secondary">{t(`${action}_copy`)}</p>
        </Dialog>
      ))}
    </div>
  )
}
