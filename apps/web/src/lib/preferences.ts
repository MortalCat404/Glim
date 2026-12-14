// A blocked storage area should not prevent signing in or switching appearance.
export function readPreference(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

export function savePreference(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Use the in-memory preference. */ }
}
