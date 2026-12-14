import { MediaTypeSchema, type MediaType } from '@glim/contracts'
import { useEffect, useState } from 'react'
import { mediaLabels } from '../../layouts/navigation.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { useCopy } from '../search/copy.js'

type Key = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'repeat' | 'isComposing' | 'defaultPrevented'>
export function galleryShortcut(event: Key, editable: boolean) {
  if (editable || event.isComposing || event.repeat || event.defaultPrevented
    || event.altKey || event.ctrlKey || event.metaKey || playbackCoordinator.getSnapshot().detailOwnerId) return
  return event.key.toLowerCase()
}

export function usePureGallery() {
  const [pure, setPure] = useState(false)
  useEffect(() => {
    function toggle(event: KeyboardEvent) {
      const editable = event.composedPath().some(node => node instanceof HTMLElement
        && (node.matches('input,textarea,select,[role="textbox"]') || node.isContentEditable))
      if (galleryShortcut(event, editable) !== 'v') return
      event.preventDefault()
      setPure(value => !value)
    }
    window.addEventListener('keydown', toggle)
    return () => window.removeEventListener('keydown', toggle)
  }, [])
  return { pure, setPure }
}

export function GalleryControls({ media, setMedia, pure, setPure }: {
  media: MediaType | undefined
  setMedia: (media: MediaType | undefined) => void
  pure: boolean
  setPure: (pure: boolean) => void
}) {
  const { t, copy } = useCopy()
  return <div className="gl-line gl-tools">
    <div className="gl-line">
      {[undefined, ...MediaTypeSchema.options].map(value => <button className="gl-pill" type="button"
        key={value ?? 'all'} aria-pressed={value === media} onClick={() => setMedia(value)}>
        {value ? t(mediaLabels[value]) : copy.all}
      </button>)}
    </div>
    <div className="gl-line gl-mode">
      <button type="button" aria-pressed={!pure} onClick={() => setPure(false)}>{copy.standard}</button>
      <button type="button" aria-pressed={pure} onClick={() => setPure(true)} aria-keyshortcuts="V">{copy.pure} <kbd>V</kbd></button>
    </div>
  </div>
}
