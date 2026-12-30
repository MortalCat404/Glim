import { DomainEventSchema, type DomainEventType, type UserDto } from '@glim/contracts'
import { useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect } from 'react'
import { singleActiveSandbox } from '../../components/sandbox/single-active.js'
import { ApiClientError, authApi } from '../../lib/api-client.js'
import type { SearchPage } from './api.js'

const catalog = ['discover', 'search', 'technique', 'assets', 'asset', 'inbox', 'collections', 'basket', 'me']
const libraryKey = ['search', 'library'] as const
const isLibrary = (key: QueryKey) => key[0] === libraryKey[0] && key[1] === libraryKey[1]

// Store only a hint, never an asset ID or a permission decision.
let pending = false
const listeners = new Set<() => void>()
function setPending(value: boolean) {
  if (pending === value) return
  pending = value
  for (const notify of listeners) notify()
}
export const pendingLibraryUpdates = {
  subscribe(notify: () => void) {
    listeners.add(notify)
    return () => {
      listeners.delete(notify)
      if (!listeners.size) pending = false
    }
  },
  getSnapshot: () => pending,
  clear: () => setPending(false),
}

function canDeferLibraryUpdate(client: QueryClient, resourceId: string) {
  if (typeof window === 'undefined' || window.location?.pathname !== '/library' || !(window.scrollY > 360)) return false
  // Check every loaded page, including unmounted cards above and below the viewport.
  // A change to an existing card may revoke access. Unknown cache state fails closed.
  const active = client.getQueriesData<InfiniteData<SearchPage>>({ queryKey: libraryKey, type: 'active' })
  const id = resourceId.toLowerCase()
  return active.length > 0 && active.every(([, data]) =>
    data?.pages?.every(page => page.items.every(item => item.id.toLowerCase() !== id)))
}

export function invalidateDiscovery(client: QueryClient, type: DomainEventType, resourceId: string | null = null) {
  const keys = type === 'TAXONOMY_CHANGED' ? [...catalog, 'taxonomy'] : catalog
  const defer = type === 'ASSET_CHANGED' && resourceId !== null && canDeferLibraryUpdate(client, resourceId)
  if (defer) void client.invalidateQueries({ queryKey: libraryKey, refetchType: 'none' })
  setPending(defer)
  return client.invalidateQueries({
    predicate: q => keys.includes(String(q.queryKey[0])) && !(defer && isLibrary(q.queryKey)),
  })
}

export function clearContent(client: QueryClient) {
  singleActiveSandbox.pauseAll()
  pendingLibraryUpdates.clear()
  client.clear()
}

export function subscribeDomainEvents(client: QueryClient) {
  let live = true
  let checking = false
  let recheck = false
  let identity = client.getQueryData<UserDto>(['session'])
  const source = typeof EventSource === 'undefined' ? null : new EventSource('/api/v1/events')
  let healthy = source?.readyState === 1
  // A denied gallery/detail request must also evict previously visited pages
  // and snippets, even if no SSE event can be delivered after revocation.
  const unsubscribe = client.getQueryCache().subscribe(event => {
    if (event.type !== 'updated') return
    // A successful fetchNextPage resets TanStack's invalidation flag even
    // though it never refreshed page one. Keep the feed stale for remounts.
    if (pending && event.action.type === 'success' && isLibrary(event.query.queryKey)) event.query.invalidate()
    const session = event.query.queryKey[0] === 'session'
    // Workspace may also refresh on visibilitychange or a membership update,
    // before our window focus handler has a chance to read the old session.
    if (session && event.action.type === 'success') {
      const user = client.getQueryData<UserDto>(['session'])
      if (user?.status !== 'ACTIVE' || (identity && (identity.id !== user.id || identity.role !== user.role))) {
        clearContent(client)
        window.location.reload()
      } else identity = user
      return
    }
    if (event.action.type !== 'error') return
    const { error } = event.action
    if (session || (error instanceof ApiClientError && [401, 403].includes(error.status))) {
      clearContent(client)
      if (!session && error instanceof ApiClientError && error.status === 401) window.location?.reload()
    }
  })

  async function revalidate(routineFocus = false) {
    if (!live) return
    // Do not drop a restore, reconnect or revocation behind a pending focus check.
    if (checking) { recheck ||= !routineFocus; return }
    checking = true
    const previous = client.getQueryData<UserDto>(['session'])
    try {
      const user = await client.fetchQuery({
        queryKey: ['session'], queryFn: ({ signal }) => authApi.me(signal), staleTime: 0, retry: false,
      })
      if (!live || !client.getQueryData(['session'])) return
      if (routineFocus && healthy && previous?.status === 'ACTIVE' && previous.id === user.id) return
      // A slow gallery refresh must never delay the next authorization check.
      pendingLibraryUpdates.clear()
      void client.invalidateQueries({ predicate: q => q.queryKey[0] !== 'session' })
    } catch {
      if (live) clearContent(client)
    } finally {
      checking = false
      if (recheck && live) { recheck = false; void revalidate() }
    }
  }

  if (source) {
    source.onmessage = event => {
      if (!live) return
      let payload: unknown
      try { payload = JSON.parse(event.data) } catch { return }
      const hint = DomainEventSchema.safeParse(payload)
      if (!hint.success) return
      const { type, resourceId } = hint.data
      if (['USER_CHANGED', 'SESSION_REVOKED', 'SPACE_CHANGED', 'GRANT_REVOKED', 'SETTINGS_CHANGED'].includes(type)) {
        // The event is only a hint. Discard dormant data and refetch active
        // content with fresh authorization even when the user ID stays the same.
        singleActiveSandbox.pauseAll()
        pendingLibraryUpdates.clear()
        client.removeQueries({ type: 'inactive', predicate: q => q.queryKey[0] !== 'session' })
        void revalidate()
      } else void invalidateDiscovery(client, type, resourceId)
    }
    source.onerror = () => { healthy = false; void revalidate() }
    source.onopen = () => {
      healthy = true
      if (live) void invalidateDiscovery(client, 'TAXONOMY_CHANGED')
    }
  }
  const restore = () => { void revalidate() }
  const focus = () => { void revalidate(true) }
  window.addEventListener('pageshow', restore)
  window.addEventListener('focus', focus)
  return () => {
    live = false
    pendingLibraryUpdates.clear()
    unsubscribe()
    source?.close()
    window.removeEventListener('pageshow', restore)
    window.removeEventListener('focus', focus)
  }
}

/** Mount once in the authenticated shell. Never use an event as evidence of access. */
export function useDomainEventsInvalidation() {
  const client = useQueryClient()
  useEffect(() => subscribeDomainEvents(client), [client])
}
