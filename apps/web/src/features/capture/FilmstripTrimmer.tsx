import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { useCaptureCopy } from './copy.js'
import { ignoredKey } from './shortcuts.js'

export interface Trim { startMs: number; endMs: number }
const seconds = (ms: number) => (ms / 1000).toFixed(2) + 's'

export function trimShortcut(key: string, currentMs: number, duration: number, range: Trim,
  media: Pick<HTMLVideoElement, 'paused' | 'play' | 'pause'>): Trim {
  const at = Math.max(0, Math.min(duration, Math.round(currentMs)))
  switch (key.toLowerCase()) {
    case 'i': return { ...range, startMs: Math.min(at, range.endMs - 1) }
    case 'o': return { ...range, endMs: Math.max(at, range.startMs + 1) }
    case ' ':
      if (media.paused) void media.play().catch(() => {})
      else media.pause()
  }
  return range
}

// Sample a finite set of local frames without disturbing the user's playhead.
function Frames({ src, duration }: { src: string; duration: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context || !duration) return
    const reader = document.createElement('video')
    reader.muted = true
    reader.preload = 'metadata'
    let i = 0
    const seek = () => { reader.currentTime = duration * (i + 0.5) / 10000 }
    const release = () => {
      reader.onloadedmetadata = reader.onseeked = null
      reader.removeAttribute('src')
      reader.load()
    }
    reader.onloadedmetadata = seek
    reader.onseeked = () => {
      const w = reader.videoWidth, h = reader.videoHeight
      const scale = Math.max(120 / w, 80 / h)
      context.drawImage(reader, (w - 120 / scale) / 2, (h - 80 / scale) / 2, 120 / scale, 80 / scale,
        i * 120, 0, 120, 80)
      if (++i < 10) seek()
      else release()
    }
    reader.src = src
    return release
  }, [src, duration])
  return <canvas ref={canvas} width="1200" height="80" aria-hidden="true" />
}

export function FilmstripTrimmer({ src, onChange }: { src: string; onChange: (range: Trim) => void }) {
  const t = useCaptureCopy()
  const video = useRef<HTMLVideoElement>(null)
  const [duration, setDuration] = useState(0)
  const [range, setRange] = useState<Trim>({ startMs: 0, endMs: 0 })
  const [position, setPosition] = useState(0)
  const [playing, setPlaying] = useState(false)
  function shortcut(key: string) {
    const el = video.current
    if (!el || !duration) return
    if (key === ' ' && el.paused && (el.currentTime * 1000 >= range.endMs || el.currentTime * 1000 < range.startMs)) {
      el.currentTime = range.startMs / 1000
    }
    const next = trimShortcut(key, el.currentTime * 1000, duration, range, el)
    if (next !== range) {
      setRange(next)
      onChange(next)
    }
  }

  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (ignoredKey(e) || !['i', 'o', ' '].includes(e.key.toLowerCase())) return
      if (e.key === ' ' && e.target instanceof HTMLElement && e.target.closest('button')) return
      e.preventDefault()
      shortcut(e.key)
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })

  return <div className="capture-trim">
    <video ref={video} playsInline preload="metadata" src={src} aria-label={t.preview} onClick={() => shortcut(' ')}
      onLoadedMetadata={e => {
        const ms = Math.round(e.currentTarget.duration * 1000)
        if (!Number.isSafeInteger(ms) || ms <= 0) return
        setDuration(ms)
        setRange({ startMs: 0, endMs: ms })
      }}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onTimeUpdate={e => {
        const el = e.currentTarget
        if (!el.paused && range.endMs && el.currentTime * 1000 >= range.endMs) {
          el.pause()
          el.currentTime = range.endMs / 1000
        }
        setPosition(Math.round(el.currentTime * 1000))
      }} />
    {duration > 0 && <>
      <div className="capture-filmstrip">
        <Frames src={src} duration={duration} />
        <div style={{ left: range.startMs / duration * 100 + '%', right: (1 - range.endMs / duration) * 100 + '%' }} />
        <input type="range" min={0} max={duration} value={position} aria-label={t.preview}
          onKeyDown={e => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || e.nativeEvent.isComposing) return
            if (['i', 'o', ' '].includes(e.key.toLowerCase())) {
              e.preventDefault()
              shortcut(e.key)
            }
          }}
          onChange={e => {
            const at = e.currentTarget.valueAsNumber
            video.current!.currentTime = at / 1000
            setPosition(at)
          }} />
      </div>
      <div className="capture-row">
        <Button size="sm" onClick={() => shortcut(' ')} aria-label={t.play} aria-keyshortcuts="Space">
          {playing ? <Pause /> : <Play />}<kbd>Space</kbd>
        </Button>
        <output>{seconds(position)}</output>
        <Button size="sm" onClick={() => shortcut('i')} aria-keyshortcuts="I"><kbd>I</kbd>{t.in} {seconds(range.startMs)}</Button>
        <Button size="sm" onClick={() => shortcut('o')} aria-keyshortcuts="O"><kbd>O</kbd>{t.out} {seconds(range.endMs)}</Button>
      </div>
    </>}
  </div>
}
