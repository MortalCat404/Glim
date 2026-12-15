import { useLocation, useNavigate } from '@tanstack/react-router'
import { AdminPage } from '../features/admin/index.js'
import { AgentsPage } from '../features/agents/index.js'
import { CollectionsPage } from '../features/collections/index.js'
import { useReferenceActions } from '../features/detail/index.js'
import { DiscoverPage } from '../features/discover/index.js'
import { InboxPage } from '../features/inbox/index.js'
import { LibraryPage } from '../features/library/index.js'
import { useAppShell } from '../layouts/AppShell.js'
import { validateFilters, type Filters, type Page } from '../layouts/navigation.js'

function Gallery({ page, filters }: { page: 'discover' | 'library'; filters: Filters }) {
  const { user, onSelectTechnique, onSearch, openCapture, openSearch } = useAppShell()
  const navigate = useNavigate()
  const { actions, overlays } = useReferenceActions(user.id)
  const { media, domain, technique, q } = filters
  // Library controls are initialized from the route. Reset them on a new
  // search or sidebar destination even when the pathname stays /library.
  return <>
    {page === 'discover'
      ? <DiscoverPage {...actions} onSelectTechnique={onSelectTechnique} onSearch={onSearch}
          onCapture={() => openCapture('media')} onOpenSearch={openSearch}
          onOpenInbox={() => void navigate({ to: '/inbox', search: {} })} />
      : <LibraryPage key={JSON.stringify([media, domain, technique, q])} {...actions}
          onCapture={() => openCapture('media')}
          {...(media && { initialMedia: media })} {...(domain && { initialDomain: domain })}
          {...(technique && { initialTechniqueId: technique })} {...(q && { initialQuery: q })} />}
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
    case 'agents': return <AgentsPage />
    case 'admin': return <AdminPage currentUserId={user.id} />
  }
}
