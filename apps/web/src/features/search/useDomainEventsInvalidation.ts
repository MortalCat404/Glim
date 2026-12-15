import { DomainEventSchema, type DomainEventType, type UserDto } from '@glim/contracts'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { authApi } from '../../lib/api-client.js'

const catalog = ['discover', 'search', 'technique', 'assets', 'asset', 'inbox', 'collections', 'basket', 'me']
export function invalidateDiscovery(client: QueryClient, type: DomainEventType) {
  const keys = type === 'TAXONOMY_CHANGED' ? [...catalog, 'taxonomy'] : catalog
  return client.invalidateQueries({ predicate: query => keys.includes(String(query.queryKey[0])) })
}

export function subscribeDomainEvents(client: QueryClient) {
  let live = true
  let checking = false
  const clearContent = () => client.removeQueries({ predicate: q => q.queryKey[0] !== 'session' })
  async function revalidate() {
    if (checking || !live) return
    checking = true
    const previous = client.getQueryData<UserDto>(['session'])
    try {
      const user = await client.fetchQuery({
        queryKey: ['session'], queryFn: ({ signal }) => authApi.me(signal), staleTime: 0, retry: false,
      })
      if (!live) return
      if (user.status !== 'ACTIVE' || (previous && previous.id !== user.id)) {
        clearContent()
        window.location.reload()
        return
      }
      await client.invalidateQueries({ predicate: q => q.queryKey[0] !== 'session' })
    } catch {
      if (live) clearContent()
    } finally { checking = false }
  }
  const source = typeof EventSource === 'undefined' ? null : new EventSource('/api/v1/events')
  if (source) {
    source.onmessage = event => {
      if (!live) return
      let payload: unknown
      try { payload = JSON.parse(event.data) } catch { return }
      const hint = DomainEventSchema.safeParse(payload)
      if (!hint.success) return
      const { type } = hint.data
      if (['USER_CHANGED', 'SESSION_REVOKED', 'SPACE_CHANGED', 'GRANT_REVOKED', 'SETTINGS_CHANGED'].includes(type)) {
        void revalidate()
      } else void invalidateDiscovery(client, type)
    }
    source.onerror = () => { void revalidate() }
    source.onopen = () => { if (live) void invalidateDiscovery(client, 'TAXONOMY_CHANGED') }
  }
  window.addEventListener('pageshow', revalidate)
  window.addEventListener('focus', revalidate)
  return () => {
    live = false
    source?.close()
    window.removeEventListener('pageshow', revalidate)
    window.removeEventListener('focus', revalidate)
  }
}

/** Mount once in the authenticated shell. Never use an event as evidence of access. */
export function useDomainEventsInvalidation() {
  const client = useQueryClient()
  useEffect(() => subscribeDomainEvents(client), [client])
}
