import {
  DomainSlugSchema, MediaTypeSchema, type DomainSlug, type MediaType, type UserRole,
} from '@glim/contracts'
import {
  Bookmark, Bot, Camera, Compass, Folder, Frame, Image, Inbox, LayoutGrid, Lightbulb,
  MousePointer2, Palette, Scissors, Shield, Spline, Type, Video, type LucideIcon,
} from 'lucide-react'
import type { MessageKey } from '../i18n/locale.js'

export type Page = 'discover' | 'library' | 'inbox' | 'collections' | 'agents' | 'admin'
export interface Filters {
  media?: MediaType
  domain?: DomainSlug
  view?: 'favorites'
}
export interface Destination {
  label: MessageKey
  icon: LucideIcon
  to: `/${Page}`
  search?: Filters
}

export function validateFilters(input: Record<string, unknown>): Filters {
  const domain = DomainSlugSchema.safeParse(input.domain)
  if (domain.success) return { domain: domain.data }
  const media = MediaTypeSchema.safeParse(input.media)
  if (media.success) return { media: media.data }
  return input.view === 'favorites' ? { view: 'favorites' } : {}
}

const domainIcons: Record<DomainSlug, LucideIcon> = {
  camera_movement: Camera, lighting: Lightbulb, composition: Frame, color: Palette,
  motion: Spline, editing: Scissors, typography: Type,
}

export const domains = DomainSlugSchema.options.map(domain => ({
  label: domain, icon: domainIcons[domain], to: '/library' as const, search: { domain },
}))

export const mediaLabels = { VIDEO: 'video', IMAGE: 'image', UI_MOTION: 'ui_motion' } as const
const primary: Destination[] = [
  { label: 'discover', icon: Compass, to: '/discover' },
  { label: 'library', icon: LayoutGrid, to: '/library' },
  { label: 'video', icon: Video, to: '/library', search: { media: 'VIDEO' } },
  { label: 'image', icon: Image, to: '/library', search: { media: 'IMAGE' } },
  { label: 'ui_motion', icon: MousePointer2, to: '/library', search: { media: 'UI_MOTION' } },
]
const personal: Destination[] = [
  { label: 'inbox', icon: Inbox, to: '/inbox' },
  { label: 'favorites', icon: Bookmark, to: '/collections', search: { view: 'favorites' } },
  { label: 'collections', icon: Folder, to: '/collections' },
]

export function navigation(role: UserRole): { title?: MessageKey; links: Destination[] }[] {
  const workspace: Destination[] = [{ label: 'agents', icon: Bot, to: '/agents' }]
  if (role === 'ADMIN') workspace.push({ label: 'admin', icon: Shield, to: '/admin' })
  return [
    { links: primary },
    { title: 'domains', links: domains },
    { title: 'personal', links: personal },
    { title: 'workspace', links: workspace },
  ]
}
