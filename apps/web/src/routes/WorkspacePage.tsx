import { useLocation, useNavigate } from '@tanstack/react-router'
import { AdminPage } from '../features/admin/index.js'
import { AgentsPage } from '../features/agents/index.js'
import { CollectionsPage } from '../features/collections/index.js'
import { ContributionsPage } from '../features/contributions/index.js'
import { useReferenceActions } from '../features/detail/index.js'
import { DiscoverPage } from '../features/discover/index.js'
import { InboxPage } from '../features/inbox/index.js'
import { LibraryPage } from '../features/library/index.js'
import { useAppShell } from '../layouts/AppShell.js'
import { validateFilters, type Filters, type Page } from '../layouts/navigation.js'

function Gallery({ page, filters }: { page: 'discover' | 'library'; filters: Filters }) {
  const { user, onSelectTechnique, onSearch, openCapture, openSearch } = useAppShell()
  const navigate = useNavigate()
  const { actions, setNavList, overlays } = useReferenceActions(user.id)
  return <>
    {page === 'discover'
      ? <DiscoverPage {...actions} onSyncNav={setNavList} onSelectTechnique={onSelectTechnique} onSearch={onSearch}
          onCapture={() => openCapture('media')} onOpenSearch={openSearch}
          onOpenInbox={() => void navigate({ to: '/inbox', search: {} })} />
      : <LibraryPage filters={filters} {...actions} onSyncNav={setNavList} onCapture={() => openCapture('media')}
          onFiltersChange={search => void navigate({ to: '/library', search, replace: true, resetScroll: false })} />}
    {overlays}
  </>
}

export function WorkspacePage({ page }: { page: Page }) {
  const { user } = useAppShell()
  const filters = validateFilters(useLocation().search)
  switch (page) {
    case 'discover':
    case 'library': return <Gallery page={page} filters={filters} />
    case 'inbox': return <InboxPage />
    case 'collections': return <CollectionsPage userId={user.id} view={filters.view} />
    case 'me': return <ContributionsPage />
    case 'agents': return <AgentsPage />
    case 'admin': return <AdminPage currentUserId={user.id} role={user.role} />
  }
}
