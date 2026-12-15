// A blocked storage area should not prevent signing in or switching appearance.
export function readPreference(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

export function savePreference(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Use the in-memory preference. */ }
}

const pureListeners = new Set<() => void>()
let pureValue = readPreference('glim.pure-gallery') === '1'

export const pureGalleryStore = {
  subscribe(notify: () => void) {
    pureListeners.add(notify)
    return () => { pureListeners.delete(notify) }
  },
  getSnapshot: () => pureValue,
  getServerSnapshot: () => false,
  set(next: boolean | ((current: boolean) => boolean)) {
    const value = typeof next === 'function' ? next(pureValue) : next
    if (value === pureValue) return
    pureValue = value
    savePreference('glim.pure-gallery', value ? '1' : '0')
    for (const notify of pureListeners) notify()
  },
}
