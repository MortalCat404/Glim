import {
  AssetDtoSchema, LicenseTypeSchema, MediaTypeSchema, PromptReferenceItemInputSchema, PromptTargetSchema,
  SharePickResolutionSchema, type LicenseType, type MediaType, type PromptReferenceItemInput, type PromptTarget,
} from '@glim/contracts'
import { useSyncExternalStore } from 'react'

export interface BasketItem extends PromptReferenceItemInput {
  code: string
  licenseType?: LicenseType | undefined
  title?: string | null | undefined
  mediaType?: MediaType | undefined
  currentVersion?: number | undefined
  segmentLabel?: string | null | undefined
}
export interface BasketState {
  items: BasketItem[]
  target: PromptTarget
  taskDescription: string
}
const initial: BasketState = { items: [], target: 'GENERAL_CHAT', taskDescription: '' }
const itemSchema = PromptReferenceItemInputSchema.extend({
  code: SharePickResolutionSchema.shape.items.element.shape.code,
  licenseType: LicenseTypeSchema.optional(),
  title: AssetDtoSchema.shape.title.optional(),
  mediaType: MediaTypeSchema.optional(),
  currentVersion: AssetDtoSchema.shape.currentVersion.optional(),
  segmentLabel: AssetDtoSchema.shape.title.optional(),
})
const listeners = new Set<() => void>()
let storageKey = 'glim.reference-basket'
function restore(): BasketState {
  try {
    const data = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
    if (typeof data?.taskDescription === 'string') {
      return { taskDescription: data.taskDescription, target: PromptTargetSchema.parse(data.target),
        items: itemSchema.array().max(20).parse(data.items) }
    }
  } catch { /* Unavailable storage or stale data. */ }
  return initial
}
let state = restore()
function publish(next: BasketState) {
  state = next
  try { sessionStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* In-memory mode. */ }
  for (const notify of listeners) notify()
}

export const basketStore = {
  subscribe(notify: () => void) {
    listeners.add(notify)
    return () => { listeners.delete(notify) }
  },
  getSnapshot: () => state,
  setUser(userId: string) {
    const key = 'glim.reference-basket.' + userId
    if (storageKey === key) return
    storageKey = key
    publish(restore())
  },
  add(value: BasketItem) {
    const item = itemSchema.parse(value)
    const found = state.items.some(row => row.assetId === item.assetId)
    if (!found && state.items.length >= 20) return false
    publish({ ...state, items: found ? state.items.map(row => row.assetId === item.assetId ? item : row) : [...state.items, item] })
    return true
  },
  remove(assetId: string) { publish({ ...state, items: state.items.filter(row => row.assetId !== assetId) }) },
  replace(items: BasketItem[]) {
    const unique = new Map(itemSchema.array().max(20).parse(items).map(item => [item.assetId, item]))
    publish({ ...initial, items: [...unique.values()] })
  },
  setTarget(target: PromptTarget) { publish({ ...state, target }) },
  setTaskDescription(taskDescription: string) { publish({ ...state, taskDescription }) },
  clear() { publish(initial) },
}

export function useBasket() {
  const snapshot = useSyncExternalStore(basketStore.subscribe, basketStore.getSnapshot, () => initial)
  return { ...basketStore, ...snapshot }
}
