import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { validateSandboxOrigin } from '../sandbox-config.js'
import { SingleActiveSandboxController } from '../single-active.js'
import { ViewportSandboxPool } from '../viewport-pool.js'
import { connectSandbox, type SandboxFrameProps } from '../SandboxFrame.js'
import { MotionSandbox } from '../MotionSandbox.js'

describe('sandbox origin isolation', () => {
  it.each([
    ['http://glim.localhost:8080', 'http://glim-sandbox.localhost:8080'],
    ['https://glim.site-a.example', 'https://sandbox.site-b.example'],
    ['https://app.example.co.uk', 'https://sandbox.other.co.uk'],
    ['https://app.example.com.cn', 'https://sandbox.other.com.cn'],
    ['http://127.0.0.1:8080', 'http://127.0.0.2:8080'],
  ])('allows %s and %s', (app, runner) => {
    expect(validateSandboxOrigin(app, runner + '/')).toEqual({
      enabled: true, origin: runner, runnerUrl: runner + '/runner.html',
    })
  })

  it.each([
    null, undefined, '', '   ', 'invalid', 'file:///runner', 'javascript:alert(1)',
    'https://example.net/runner', 'https://user:pass@example.net', 'https://example.net?token=x',
    'https://example.net#x', 'https://a..b', 'https://bad name.com',
  ])('disables invalid origin %s', runner => {
    expect(validateSandboxOrigin('https://glim.example', runner)).toEqual({
      enabled: false, reason: 'UNCONFIGURED',
    })
  })

  it.each([
    ['invalid', 'https://example.net', 'UNCONFIGURED'],
    ['https://app.example.com', 'http://example.net', 'INSECURE_PROTOCOL'],
    ['http://glim.localhost:8080', 'http://glim.localhost:8081', 'SAME_HOST_PORT_SWAP_FORBIDDEN'],
    ['http://glim.example.com:8080', 'http://glim.example.com:8081', 'SAME_HOST_PORT_SWAP_FORBIDDEN'],
    ['https://app.example.com', 'https://APP.example.com.:8443', 'SAME_HOST_PORT_SWAP_FORBIDDEN'],
    ['http://127.0.0.1:8080', 'http://127.0.0.1:8081', 'SAME_HOST_PORT_SWAP_FORBIDDEN'],
    ['http://127.1:8080', 'http://127.0.0.1:8081', 'SAME_HOST_PORT_SWAP_FORBIDDEN'],
    ['http://127.0.0.1', 'http://[::ffff:127.0.0.1]:8081', 'SAME_HOST_PORT_SWAP_FORBIDDEN'],
    ['http://[::1]', 'http://[0:0:0:0:0:0:0:1]:90', 'SAME_HOST_PORT_SWAP_FORBIDDEN'],
    ['https://app.example.com', 'https://sandbox.example.com', 'SAME_SITE_FORBIDDEN'],
    ['https://example.com', 'https://sub.sandbox.example.com', 'SAME_SITE_FORBIDDEN'],
    ['https://a.example.co.uk', 'https://b.example.co.uk', 'SAME_SITE_FORBIDDEN'],
    ['https://a.one.shared.example', 'https://b.two.shared.example', 'SAME_SITE_FORBIDDEN'],
    ['https://x.a.localhost', 'https://y.a.localhost', 'SAME_SITE_FORBIDDEN'],
  ])('rejects %s and %s', (app, runner, reason) => {
    expect(validateSandboxOrigin(app, runner)).toEqual({ enabled: false, reason })
  })
})

describe('single active sandbox', () => {
  let controller: SingleActiveSandboxController
  beforeEach(() => {
    vi.useFakeTimers()
    controller = new SingleActiveSandboxController()
  })
  afterEach(() => {
    controller.pauseAll()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('debounces a hover and deactivates synchronously', () => {
    controller.requestActivate('a')
    vi.advanceTimersByTime(149)
    expect(controller.activeId).toBeNull()
    vi.advanceTimersByTime(1)
    expect(controller.isActive('a')).toBe(true)
    controller.deactivate('a')
    expect(controller.activeId).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('preserves one owner and at most one timer across 75 rapid transitions', () => {
    const ids = Array.from({ length: 75 }, (_, i) => String(i))
    const history: (string | null)[] = []
    const unsubscribe = controller.subscribe(() => {
      history.push(controller.activeId)
      expect(ids.filter(id => controller.isActive(id)).length).toBeLessThanOrEqual(1)
    })
    ids.forEach((id, i) => {
      controller.requestActivate(id)
      vi.advanceTimersByTime(i % 5 === 0 ? 155 : 10)
      expect(vi.getTimerCount()).toBeLessThanOrEqual(1)
    })
    vi.runAllTimers()
    expect(history).toEqual([...ids.filter((_, i) => i % 5 === 0), '74'])
    unsubscribe()
    controller.deactivate('74')
    expect(controller.activeId).toBeNull()
    expect(history.at(-1)).toBe('74')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels pending hovers on leave, unmount, pauseAll and immediate activation', () => {
    controller.requestActivate('a')
    controller.deactivate('a')
    vi.runAllTimers()
    expect(controller.activeId).toBeNull()
    controller.requestActivate('b', { delayMs: 25 })
    controller.activateImmediate('detail')
    controller.deactivate('b')
    vi.runAllTimers()
    expect(controller.activeId).toBe('detail')
    controller.requestActivate('c')
    controller.pauseAll()
    vi.runAllTimers()
    expect(controller.activeId).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not let a late leave cancel the next owner', () => {
    controller.activateImmediate('one')
    controller.requestActivate('two', { delayMs: 20 })
    controller.deactivate('one')
    vi.advanceTimersByTime(20)
    expect(controller.activeId).toBe('two')
  })

  it('cancels pending hovers and requires a new hover 120ms after the last scroll', () => {
    const host = new EventTarget()
    vi.stubGlobal('window', host)
    const stop = controller.watchHoverScroll()
    controller.requestActivate('pending')
    vi.advanceTimersByTime(149)
    host.dispatchEvent(new Event('scroll'))
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(100)
    host.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(119)
    controller.requestActivate('passing')
    expect(vi.getTimerCount()).toBe(0)
    expect(controller.activeId).toBeNull()
    vi.advanceTimersByTime(1)
    controller.requestActivate('settled')
    vi.advanceTimersByTime(149)
    expect(controller.activeId).toBeNull()
    vi.advanceTimersByTime(1)
    expect(controller.activeId).toBe('settled')
    controller.deactivate('settled')
    stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('shares one passive scroll listener and leaves explicit play and active owners alone', () => {
    const host = new EventTarget()
    vi.stubGlobal('window', host)
    const add = vi.spyOn(host, 'addEventListener')
    const remove = vi.spyOn(host, 'removeEventListener')
    const first = controller.watchHoverScroll()
    const second = controller.watchHoverScroll()
    expect(add).toHaveBeenCalledExactlyOnceWith('scroll', expect.any(Function), { passive: true })
    first()
    expect(remove).not.toHaveBeenCalled()
    host.dispatchEvent(new Event('scroll'))
    controller.activateImmediate('detail')
    host.dispatchEvent(new Event('scroll'))
    controller.requestActivate('passing')
    vi.advanceTimersByTime(300)
    expect(controller.activeId).toBe('detail')
    second()
    expect(remove).toHaveBeenCalledExactlyOnceWith('scroll', add.mock.calls[0]![1])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not reset an in-flight hover countdown on repeated pointer moves over the same card', () => {
    controller.requestActivate('a')
    vi.advanceTimersByTime(100)
    controller.requestActivate('a')
    vi.advanceTimersByTime(50)
    expect(controller.activeId).toBe('a')
    controller.deactivate('a')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('auto-activates the hovered card after scrolling settles without requiring pointer leave/re-enter', () => {
    const win = new EventTarget()
    const docEl = new EventTarget()
    let hitElement: Element | null = null
    const doc = Object.assign(new EventTarget(), {
      documentElement: docEl,
      elementFromPoint: vi.fn(() => hitElement),
    })
    vi.stubGlobal('window', win)
    vi.stubGlobal('document', doc)

    const cardA = { parentElement: null, isConnected: true, matches: () => false } as unknown as Element
    const cardB = { parentElement: null, isConnected: true, matches: () => false } as unknown as Element
    const childOfB = { parentElement: cardB, isConnected: true, matches: () => false } as unknown as Element
    const stopA = controller.watchHoverTarget(cardA, () => controller.requestActivate('a'), 'a')
    const stopB = controller.watchHoverTarget(cardB, () => controller.requestActivate('b'), 'b')

    // User's fine pointer rests at (300, 260) while card A is active, then scrolls onto card B.
    doc.dispatchEvent(Object.assign(new Event('pointermove'), { pointerType: 'mouse', clientX: 300, clientY: 260 }))
    controller.activateImmediate('a')
    hitElement = childOfB

    win.dispatchEvent(new Event('scroll'))
    // During scroll cooldown (120ms), card B cannot mount early even if pointerenter fired mid-scroll.
    vi.advanceTimersByTime(80)
    controller.requestActivate('b')
    expect(controller.activeId).toBe('a')

    // 120ms after the last scroll event, settle triggers once: old hover card A deactivates and B queues 150ms.
    vi.advanceTimersByTime(40)
    expect(controller.activeId).toBeNull()
    vi.advanceTimersByTime(149)
    expect(controller.activeId).toBeNull()
    vi.advanceTimersByTime(1)
    expect(controller.activeId).toBe('b')

    // Scrolling onto empty space deactivates card B and leaves zero timers (0Hz idle).
    hitElement = null
    win.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(120)
    expect(controller.activeId).toBeNull()
    expect(vi.getTimerCount()).toBe(0)

    // pauseAll (detail modal mutex) cancels any pending settle timer cleanly.
    hitElement = childOfB
    win.dispatchEvent(new Event('scroll'))
    controller.pauseAll()
    vi.advanceTimersByTime(500)
    expect(controller.activeId).toBeNull()
    expect(vi.getTimerCount()).toBe(0)

    stopA()
    stopB()
  })
})

describe('viewport sandbox pool', () => {
  it('caps concurrent visible slots, prioritizes higher visibility and hovered cards, and promotes on leave', () => {
    const pool = new ViewportSandboxPool(3)
    pool.join('edge', 0.1)
    pool.join('a', 1)
    pool.join('b', 0.9)
    pool.join('c', 0.8)
    expect(pool.activeCount).toBe(3)
    expect(['a', 'b', 'c'].every(id => pool.isActive(id))).toBe(true)
    expect(pool.isActive('edge')).toBe(false)
    pool.setHovered('edge', true)
    expect(pool.isActive('edge')).toBe(true)
    expect(pool.isActive('c')).toBe(false)
    pool.setHovered('edge', false)
    pool.leave('b')
    expect(pool.activeCount).toBe(3)
    expect(pool.isActive('b')).toBe(false)
    expect(pool.isActive('edge')).toBe(true)
    for (const id of ['a', 'c', 'edge']) pool.leave(id)
    expect(pool.activeCount).toBe(0)
  })
})

describe('read-only fallback', () => {
  it('escapes source and displays motion data including zero values and a host preview', () => {
    const html = renderToStaticMarkup(createElement(MotionSandbox, {
      motionKind: 'CODE', motionCode: '<script>hello()</script>', preview: createElement('video'),
      motionParams: { durationMs: 0, easing: 'ease-out', spring: { damping: 0 }, displacement: { x: 0, y: 16 } },
    }))
    expect(html).not.toMatch(/<iframe|<script/)
    for (const text of ['SANDBOX_ORIGIN', '&lt;script&gt;', '0 ms', '<svg', 'ease-out', 'damping 0', 'x 0 · y 16', '<video']) {
      expect(html).toContain(text)
    }
  })

  it.each(['IDEA', 'RECORDING'] as const)('never mounts an iframe for %s', motionKind => {
    const html = renderToStaticMarkup(createElement(MotionSandbox, {
      motionKind, appOrigin: 'https://host.example', sandboxOrigin: 'https://other.example',
      motionIdea: { trigger: 'Hover', change: 'Fade', endState: 'Visible' },
      motionCode: 'throw new Error()', mode: 'immediate',
    }))
    expect(html).not.toMatch(/<iframe|Play preview/)
    expect(html).toMatch(/Hover.*Fade.*Visible/)
  })

  it('uses icon-only pause/play HUD without stop or replay buttons in detail controls mode', () => {
    const html = renderToStaticMarkup(createElement(MotionSandbox, {
      motionKind: 'CODE',
      motionCode: 'export default () => null',
      appOrigin: 'https://host.example',
      sandboxOrigin: 'https://other.example',
      mode: 'immediate',
      controls: 'detail',
    }))
    expect(html).toContain('class="dstage-hud"')
    expect(html).toContain('class="dstage-play"')
    expect(html).not.toMatch(/Stop preview|停止预览|Replay|重播|ms-sandbox-bar/)
  })
})

describe('host bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function fixture() {
    const host = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
    vi.stubGlobal('window', host)
    const init = vi.fn<(data: { type: string; nonce: string }, origin: string, ports: MessagePort[]) => void>()
    const source = { postMessage: init }
    const frame = Object.assign(new EventTarget(), { contentWindow: source })
    const props: SandboxFrameProps = {
      runnerUrl: 'https://preview.example/runner.html', code: 'test', theme: 'light', reducedMotion: false,
      title: 'Confidential title', onEvent: vi.fn(),
    }
    const fail = vi.fn()
    const bridge = connectSandbox(frame as unknown as HTMLIFrameElement, props, fail)
    frame.dispatchEvent(new Event('load'))
    const [challenge, target, ports] = init.mock.calls[0]!
    expect(challenge).toEqual({ type: 'glim:sandbox:init', nonce: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(target).toBe('*')
    const port = ports[0]!
    const messages: unknown[] = []
    port.onmessage = event => messages.push(event.data)
    const ready = { type: 'ready', nonce: challenge.nonce }
    function echo(sender = source, data = ready, origin = 'null') {
      host.dispatchEvent(Object.assign(new Event('message'), { data, source: sender, origin, ports: [] }))
    }
    return { frame, props, init, bridge, port, messages, ready, echo, fail }
  }

  it('requires both challenges, sends only render fields and closes the port on cleanup', async () => {
    const { props, bridge, port, messages, ready, echo } = fixture()
    const tick = () => new Promise<void>(resolve => setImmediate(resolve))
    try {
      port.postMessage(ready)
      echo({ postMessage: vi.fn() })
      echo(undefined, { ...ready, nonce: 'wrong' })
      echo(undefined, ready, 'https://preview.example')
      await tick()
      await tick()
      expect(messages).toEqual([])
      bridge.update({ ...props, code: 'updated' })
      echo()
      port.postMessage(ready)
      echo()
      await vi.waitFor(() => expect(messages).toHaveLength(1))
      expect(messages[0]).toEqual({ type: 'render', code: 'updated', theme: 'light', reducedMotion: false })
      bridge.update({ ...props, code: 'updated', paused: true })
      bridge.update({ ...props, code: 'updated', paused: false })
      port.postMessage({ type: 'rendered', durationMs: 1, extra: 'unexpected' })
      port.postMessage({ type: 'rendered', durationMs: 0.5 })
      await vi.waitFor(() => expect(props.onEvent).toHaveBeenCalledTimes(1))
      expect(props.onEvent).toHaveBeenCalledWith({ type: 'rendered', durationMs: 0.5 })
      const closed = new Promise(resolve => port.addEventListener('close', resolve, { once: true }))
      bridge.close()
      await closed
      expect(messages.slice(1)).toEqual([{ type: 'pause' }, { type: 'resume' }, { type: 'dispose' }])
    } finally {
      bridge.close()
      port.close()
    }
  })

  it('never rebinds after navigation and clears the timeout on failure', () => {
    vi.useFakeTimers()
    const { init, frame, bridge, fail, port } = fixture()
    frame.dispatchEvent(new Event('load'))
    expect(init).toHaveBeenCalledTimes(1)
    expect(fail).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    bridge.close()
    port.close()
  })

  it('times out a missing port confirmation without sending code', () => {
    vi.useFakeTimers()
    const { bridge, fail, echo, port, messages } = fixture()
    echo()
    vi.advanceTimersByTime(10_000)
    expect(fail).toHaveBeenCalledTimes(1)
    expect(messages).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    bridge.close()
    port.close()
  })
})
