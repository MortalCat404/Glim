import {
  AssetOriginSchema, CollectionDtoSchema, DomainSlugSchema, LicenseTypeSchema, MediaTypeSchema,
  SharePickQuerySchema, TechniqueDtoSchema,
  type AssetOrigin, type DomainSlug, type LicenseType, type MediaType, type UserRole,
} from '@glim/contracts'
import {
  Bookmark, Bot, Brush, Camera, ChartColumn, Compass, Component, Folder, Frame, Globe, Image, Inbox, LayoutGrid,
  Lightbulb, MousePointer2, Palette, Scissors, Shield, Spline, Star, Type, Video, type LucideIcon,
} from 'lucide-react'
import type { MessageKey } from '../i18n/locale.js'

export type Page = 'discover' | 'library' | 'inbox' | 'collections' | 'me' | 'agents' | 'admin'
export const sorts = ['featured', 'citations', 'newest', 'relevance'] as const
export interface Filters {
  collectionId?: string
  exclude?: string[]
  sort?: typeof sorts[number]
  useTags?: string[]
  styleTags?: string[]
  licenseType?: LicenseType
  origin?: AssetOrigin
  media?: MediaType
  domain?: DomainSlug | DomainSlug[]
  view?: 'favorites'
  q?: string
  technique?: string
  pick?: string
}
export interface Destination {
  label: MessageKey
  icon: LucideIcon
  to: `/${Page}`
  search?: Filters
}

function list(value: unknown) {
  return [...new Set((Array.isArray(value) ? value : [value])
    .flatMap(item => typeof item === 'string' ? item.split(/[,，]/) : [])
    .map(item => item.trim()).filter(Boolean))]
}

export function domainList(domain: Filters['domain']): DomainSlug[] {
  return Array.isArray(domain) ? domain : domain ? [domain] : []
}

export function validateFilters(input: Record<string, unknown>): Filters {
  const filters: Filters = {}
  const domains = list(input.domain).filter((slug): slug is DomainSlug => DomainSlugSchema.safeParse(slug).success)
  const collection = CollectionDtoSchema.shape.id.safeParse(input.collectionId)
  const license = LicenseTypeSchema.safeParse(input.licenseType)
  const origin = AssetOriginSchema.safeParse(input.origin)
  const sort = sorts.find(key => key === input.sort)
  const exclude = list(input.exclude).filter(id => TechniqueDtoSchema.shape.id.safeParse(id).success).slice(0, 100)
  if (collection.success) filters.collectionId = collection.data
  if (license.success) filters.licenseType = license.data
  if (origin.success) filters.origin = origin.data
  if (sort) filters.sort = sort
  if (exclude.length) filters.exclude = exclude
  for (const key of ['useTags', 'styleTags'] as const) {
    const tags = list(input[key]).filter(tag => tag.length <= 128 && !tag.includes('\0')).slice(0, 50)
    if (tags.length) filters[key] = tags
  }
  const media = MediaTypeSchema.safeParse(input.media)
  const technique = TechniqueDtoSchema.shape.id.safeParse(input.technique)
  const pick = SharePickQuerySchema.safeParse({ pick: input.pick })
  const term = typeof input.q === 'string' ? input.q.trim() : ''
  if (domains.length) filters.domain = domains.length === 1 ? domains[0]! : domains
  if (media.success) filters.media = media.data
  if (input.view === 'favorites') filters.view = 'favorites'
  if (term && term.length <= 256 && !term.includes('\0')) filters.q = term
  if (technique.success) filters.technique = technique.data
  if (pick.success) filters.pick = pick.data.pick
  return filters
}

export const PRIMARY_DOMAIN_SLUGS: readonly DomainSlug[] = [
  'motion', 'web_interaction', 'camera_movement', 'lighting', 'art_style', 'diagram',
]

export const DOMAIN_DISPLAY_ORDER: readonly DomainSlug[] = [
  ...PRIMARY_DOMAIN_SLUGS,
  ...DomainSlugSchema.options.filter(slug => !PRIMARY_DOMAIN_SLUGS.includes(slug)),
]

const domainIcons: Record<DomainSlug, LucideIcon> = {
  motion: Spline, web_interaction: Globe, camera_movement: Camera, lighting: Lightbulb,
  art_style: Brush, diagram: ChartColumn, composition: Frame, color: Palette,
  editing: Scissors, typography: Type, ui_component: Component,
}

export const domains = DOMAIN_DISPLAY_ORDER.map(domain => ({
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
  const workspace: Destination[] = [
    { label: 'me', icon: Star, to: '/me' },
    { label: 'agents', icon: Bot, to: '/agents' },
  ]
  if (role === 'ADMIN' || role === 'CURATOR') workspace.push({ label: role === 'ADMIN' ? 'admin' : 'taxonomy', icon: Shield, to: '/admin' })
  return [
    { links: primary },
    { title: 'domains', links: domains },
    { title: 'personal', links: personal },
    { title: 'workspace', links: workspace },
  ]
}
