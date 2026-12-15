import type { CollectionDto, UserDto } from '@glim/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { Box, Ellipsis, Folder, PanelLeft, X } from 'lucide-react'
import { validateSandboxOrigin } from '../components/sandbox/sandbox-config.js'
import { BrandMark } from '../components/ui/BrandMark.js'
import { Button } from '../components/ui/Button.js'
import { Tooltip } from '../components/ui/Tooltip.js'
import { referenceApi } from '../features/detail/reference-api.js'
import { useLocale } from '../i18n/locale.js'
import { domainList, navigation, validateFilters } from './navigation.js'
import { AccountMenu, roleMessageKeys } from './Topbar.js'

interface SidebarProps {
  user: UserDto
  mode: 'full' | 'rail' | 'drawer' | 'collapsed'
  onToggle: () => void
  onNavigate: () => void
  onOpenShortcuts: () => void
}

function SandboxStatus({ rail }: { rail: boolean }) {
  const { t } = useLocale()
  const config = validateSandboxOrigin(window.location.origin, import.meta.env.VITE_SANDBOX_ORIGIN)
  const status = t(config.enabled ? 'sandbox_enabled' : 'sandbox_disabled')
  return (
    <Tooltip label={config.enabled ? status : t('sandbox_hint')} side="right">
      <div className="sandbox-status" tabIndex={0} role="status" data-enabled={config.enabled} aria-label={status}>
        <Box />{!rail && <span>{status}</span>}
      </div>
    </Tooltip>
  )
}

export function Sidebar({ mode, user, onToggle, onNavigate, onOpenShortcuts }: SidebarProps) {
  const { t } = useLocale()
  const location = useLocation()
  const filters = validateFilters(location.search)
  const rail = mode === 'rail'
  const toggle = t(rail ? 'expand_sidebar' : 'collapse_sidebar')

  const inboxQuery = useQuery({
    queryKey: ['inbox', 'sidebar-count'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/inbox?limit=50', {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal,
      })
      if (!response.ok) return 0
      const data = await response.json() as { items?: unknown[] }
      return Array.isArray(data.items) ? data.items.length : 0
    },
    staleTime: 30_000,
    retry: false,
  })

  const collectionsQuery = useQuery({
    queryKey: ['collections', 'sidebar'],
    queryFn: ({ signal }) => referenceApi<CollectionDto[]>('collections', 'GET', undefined, signal),
    staleTime: 30_000,
    retry: false,
  })

  const inboxCount = inboxQuery.data ?? 0
  const allCollections = collectionsQuery.data ?? []
  const favCollection = allCollections.find(row => row.isFavorite && row.ownerId === user.id)
  const sharedCollections = allCollections.filter(row => row.isShared && !row.isFavorite).slice(0, 3)

  const pinned = !rail && sharedCollections.some(row => row.id === filters.collectionId)
  const domains = domainList(filters.domain)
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
        {navigation(user.role).map(({ title, links }) => (
          <div className="nav-group" key={title ?? 'primary'}>
            {title === 'personal' ? (
              <div className="nav-group-head">
                <h2>{t(title)}</h2>
                <Link to="/collections" search={{}} activeOptions={{ exact: true }} onClick={onNavigate}>{t('all')}</Link>
              </div>
            ) : title ? (
              <h2>{t(title)}</h2>
            ) : null}
            {links.map(({ to, label, icon: Icon, search }) => {
              const isInbox = label === 'inbox'
              const isFav = label === 'favorites'
              const badgeCount = isInbox ? inboxCount : isFav ? (favCollection?.itemCount ?? 0) : 0
              const current = location.pathname === to && (to === '/collections'
                ? isFav ? filters.view === 'favorites' : !filters.view && !pinned
                : to !== '/library' ? true
                : search?.media ? filters.media === search.media
                : search?.domain ? domainList(search.domain).some(slug => domains.includes(slug))
                : !filters.media && !domains.length)
              const link = (
                <Link key={label} to={to} search={search ?? {}} activeOptions={{ exact: true }}
                  aria-current={current ? 'page' : undefined} className="nav-link" onClick={onNavigate} aria-label={t(label)}
                  data-media={search?.media} data-domain={search?.domain}>
                  {!rail && search?.domain ? <span className="domain-dot" /> : <Icon />}
                  {!rail && <span className="nav-lb">{t(label)}</span>}
                  {!rail && isInbox && inboxCount > 0 && <span className="nav-pill-cnt">{inboxCount}</span>}
                  {!rail && isFav && badgeCount > 0 && <span className="nav-cnt">{badgeCount}</span>}
                  {rail && isInbox && inboxCount > 0 && <span className="rail-badge">{inboxCount}</span>}
                </Link>
              )
              return rail ? (
                <Tooltip key={label} side="right" label={badgeCount > 0 ? `${t(label)} (${badgeCount})` : t(label)}>
                  {link}
                </Tooltip>
              ) : link
            })}
            {!rail && title === 'personal' && sharedCollections.map(collection => (
              <Link key={collection.id} to="/collections" search={{ collectionId: collection.id }}
                activeOptions={{ exact: true }} className="nav-link" onClick={onNavigate}
                aria-current={location.pathname === '/collections' && !filters.view && filters.collectionId === collection.id ? 'page' : undefined}>
                <Folder />
                <span className="nav-lb">{collection.name}</span>
                {collection.itemCount > 0 && <span className="nav-cnt">{collection.itemCount}</span>}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-foot">
        <SandboxStatus rail={rail} />
        <AccountMenu user={user} onOpenShortcuts={onOpenShortcuts} side="top" align="start" trigger={
          <button type="button" className="sb-user" aria-label={t('account')}>
            <span className="sb-avatar" aria-hidden="true">{Array.from(user.name)[0]?.toUpperCase()}</span>
            {!rail && <>
              <span className="sb-user-meta">
                <span className="sb-user-name">{user.name}</span>
                <span className="sb-user-role">{t(roleMessageKeys[user.role])}</span>
              </span>
              <Ellipsis />
            </>}
          </button>
        } />
      </div>
    </aside>
  )
}
