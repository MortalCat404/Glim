import { useCallback, useSyncExternalStore } from 'react'

const serverSnapshot = () => false

export function useMediaQuery(query: string) {
  const subscribe = useCallback((update: () => void) => {
    const media = window.matchMedia(query)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, serverSnapshot)
}

export const compactQuery = '(max-width: 640px)'
