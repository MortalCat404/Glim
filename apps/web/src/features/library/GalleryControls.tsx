import { MediaTypeSchema, type MediaType } from '@glim/contracts'
import { Eye, Image, LayoutGrid, MousePointer2, Video } from 'lucide-react'
import { useCallback, useSyncExternalStore } from 'react'
import { mediaLabels } from '../../layouts/navigation.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { pureGalleryStore } from '../../lib/preferences.js'
import { useCopy } from '../search/copy.js'

type Key = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'repeat' | 'isComposing' | 'defaultPrevented'>
export function galleryShortcut(event: Key, editable: boolean) {
  if (editable || event.isComposing || event.repeat || event.defaultPrevented
    || event.altKey || event.ctrlKey || event.metaKey || playbackCoordinator.getSnapshot().detailOwnerId) return
  return event.key.toLowerCase()
}

export function usePureGallery() {
  const pure = useSyncExternalStore(
    pureGalleryStore.subscribe,
    pureGalleryStore.getSnapshot,
    pureGalleryStore.getServerSnapshot,
  )
  const setPure = useCallback((next: boolean | ((current: boolean) => boolean)) => {
    pureGalleryStore.set(next)
  }, [])
  return { pure, setPure }
}

const mediaIcons = { VIDEO: Video, IMAGE: Image, UI_MOTION: MousePointer2 } as const

export function GalleryControls({ media, setMedia, pure, setPure, compact = false }: {
  compact?: boolean
  media: MediaType | undefined
  setMedia: (media: MediaType | undefined) => void
  pure: boolean
  setPure: (pure: boolean) => void
}) {
  const { t, copy } = useCopy()
  return (
    <div className="gl-line gl-tools">
      <div className="gl-seg" role="group" aria-label={copy.all}>
        {[undefined, ...MediaTypeSchema.options].map(value => {
          const Icon = value ? mediaIcons[value] : LayoutGrid
          return (
            <button type="button" key={value ?? 'all'} aria-pressed={value === media} onClick={() => setMedia(value)}>
              <Icon />{value ? t(mediaLabels[value]) : copy.all}
            </button>
          )
        })}
      </div>
      {!compact && <GalleryViewModes pure={pure} setPure={setPure} />}
    </div>
  )
}

export function GalleryViewModes({ pure, setPure }: { pure: boolean; setPure: (pure: boolean) => void }) {
  const { copy } = useCopy()
  return <div className="gl-mode" role="group" aria-label={copy.standard}>
    <button type="button" aria-pressed={!pure} onClick={() => setPure(false)}>{copy.standard}</button>
    <button type="button" aria-pressed={pure} onClick={() => setPure(true)} aria-keyshortcuts="V">
      <Eye />{copy.pure} <kbd>V</kbd>
    </button>
  </div>
}

export function GalleryViewToggle({ pure, setPure }: { pure: boolean; setPure: (pure: boolean) => void }) {
  const { copy } = useCopy()
  return <button type="button" className="gl-view-toggle btn icon" aria-label={copy.pure}
    title={pure ? copy.standard : copy.pure} aria-pressed={pure} onClick={() => setPure(!pure)}>
    <Eye />
  </button>
}
