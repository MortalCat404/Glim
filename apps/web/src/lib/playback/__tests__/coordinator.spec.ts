import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { singleActiveSandbox } from '../../../components/sandbox/single-active.js'
import { PlaybackCoordinator } from '../coordinator.js'

const slot = () => ({ onPlay: vi.fn(), onPause: vi.fn(), onRelease: vi.fn() })

describe('PlaybackCoordinator', () => {
  let playback: PlaybackCoordinator
  let media: EventTarget
  beforeEach(() => {
    vi.useFakeTimers()
    media = new EventTarget()
    vi.stubGlobal('matchMedia', vi.fn(() => media))
    playback = new PlaybackCoordinator()
  })
  afterEach(() => {
    playback.dispose()
    singleActiveSandbox.pauseAll()
    vi.useRealTimers()
  })

  it('runs at 0Hz with one timeout per hover and no frame or polling clock', () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame')
    const polls = vi.spyOn(globalThis, 'setInterval')
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60_000)
    const a = slot()
    playback.requestHoverPlay('a', a)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(149)
    expect(a.onPlay).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(a.onPlay).toHaveBeenCalledOnce()
    playback.cancelHoverPlay('a')
    expect(a.onPause).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    expect(frames).not.toHaveBeenCalled()
    expect(polls).not.toHaveBeenCalled()
  })

  it('pauses before playing through 50 rapid switches, including interrupted hovers', () => {
    let activeCount = 0
    const played: number[] = []
    for (let i = 0; i < 50; i++) {
      playback.requestHoverPlay(String(i), {
        onPlay() {
          expect(++activeCount).toBe(1)
          played.push(i)
        },
        onPause() { expect(--activeCount).toBe(0) },
      })
      vi.advanceTimersByTime(i % 5 === 0 ? 150 : 10)
      expect(activeCount).toBeLessThanOrEqual(1)
      expect(vi.getTimerCount()).toBeLessThanOrEqual(1)
    }
    vi.runAllTimers()
    expect(played).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 49])
    playback.cancelHoverPlay('49')
    expect(activeCount).toBe(0)
  })

  it('cancels pending and active previews including the sandbox until the last owner exits', () => {
    const a = slot(), b = slot()
    singleActiveSandbox.activateImmediate('sandbox')
    singleActiveSandbox.requestActivate('next')
    playback.activateExplicit('a', a)
    playback.requestHoverPlay('b', b)
    playback.enterDetailMutex('detail')
    expect(a.onPause).toHaveBeenCalledOnce()
    expect(singleActiveSandbox.activeId).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    playback.enterDetailMutex('nested')
    playback.exitDetailMutex('unrelated')
    playback.exitDetailMutex('nested')
    playback.requestHoverPlay('b', b)
    playback.activateExplicit('b', b)
    vi.runAllTimers()
    expect(b.onPlay).not.toHaveBeenCalled()
    expect(playback.getSnapshot().detailOwnerId).toBe('detail')
    playback.exitDetailMutex('detail')
    playback.requestHoverPlay('b', b)
    vi.advanceTimersByTime(150)
    expect(b.onPlay).toHaveBeenCalledOnce()
  })

  it('responds to reduced motion immediately but permits explicit activation', () => {
    const a = slot(), b = slot()
    playback.requestHoverPlay('a', a)
    vi.advanceTimersByTime(150)
    playback.requestHoverPlay('b', b)
    media.dispatchEvent(Object.assign(new Event('change'), { matches: true }))
    expect(a.onPause).toHaveBeenCalledOnce()
    playback.requestHoverPlay('b', b)
    vi.runAllTimers()
    expect(b.onPlay).not.toHaveBeenCalled()
    playback.activateExplicit('b', b)
    expect(b.onPlay).toHaveBeenCalledOnce()
    media.dispatchEvent(Object.assign(new Event('change'), { matches: false }))
    playback.requestHoverPlay('a', a)
    vi.runAllTimers()
    expect(b.onPause).toHaveBeenCalledOnce()
  })

  it('releases active, pending and previously paused slots exactly once on viewport exit', () => {
    const a = slot(), b = slot(), c = slot()
    playback.activateExplicit('a', a)
    playback.activateExplicit('b', b)
    playback.requestHoverPlay('c', c)
    for (const id of ['b', 'a', 'c', 'b']) playback.notifyOutOfViewport(id)
    expect(b.onPause).toHaveBeenCalledBefore(b.onRelease)
    expect(a.onPause).toHaveBeenCalledBefore(a.onRelease)
    for (const item of [a, b, c]) expect(item.onRelease).toHaveBeenCalledOnce()
    vi.runAllTimers()
    expect(c.onPlay).not.toHaveBeenCalled()
  })

  it('keeps snapshots stable between changes and allows unsubscribing', () => {
    const notify = vi.fn()
    const off = playback.subscribe(notify)
    const idle = playback.getSnapshot()
    playback.cancelHoverPlay('other')
    expect(playback.getSnapshot()).toBe(idle)
    playback.requestHoverPlay('card', slot())
    expect(playback.getSnapshot().pendingId).toBe('card')
    off()
    playback.cancelHoverPlay('card')
    vi.runAllTimers()
    expect(playback.getSnapshot()).toEqual(idle)
    expect(notify).toHaveBeenCalledOnce()
  })
})
