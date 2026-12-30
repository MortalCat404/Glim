import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'
import { BenchError, check, cli, origin, report } from './bench-50k.mjs'

const help = `node scripts/bench-cdp.mjs [--email EMAIL --password PASSWORD | --invite-url URL]
  --app-origin ORIGIN      http://glim.localhost:8080
  --sandbox-origin ORIGIN  http://glim-sandbox.localhost:8080 (must match the web build)
  --viewport WxH           3840x2160 CSS pixels, device scale 1
  --invite-url URL         Consumes one invite. Supply --email if bound. Omitted
                          credentials for a disposable user are randomly generated.
  --dry-run                Offline import, frame, idle, heap and failure-path checks
  --help                   Show usage
Credentials may also use GLIM_EMAIL, GLIM_PASSWORD, GLIM_INVITE_URL.
Honors PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH. Requires a scrollable library and
at least two runnable CODE previews. Gates: >=57 FPS, <1000 gallery elements,
<=100 ms filter feedback, 0 idle callbacks, <5% CPU, one sandbox, <=3 blur layers.
Post-GC growth at #25 and #50 is limited to max(8 MiB, 25% of heap at #5).`
const runnerRequire = createRequire(new URL('../apps/sandbox/package.json', import.meta.url))
const MiB = 1024 ** 2
const scrollMs = 3000
const idleMs = 2000

function viewport(raw) {
  const match = /^(\d+)x(\d+)$/.exec(raw)
  check(match && +match[1] > 0 && +match[2] > 0, 'Expected a positive --viewport WxH')
  return { width: +match[1], height: +match[2] }
}

async function authenticate(page, app, args) {
  const invitation = args['invite-url'] ?? process.env.GLIM_INVITE_URL
  const email = args.email ?? process.env.GLIM_EMAIL
  const password = args.password ?? process.env.GLIM_PASSWORD
  let body = { email, password }
  if (invitation) {
    const url = URL.parse(invitation, app)
    const token = url?.pathname.match(/^\/invite\/([\w-]+)$/)?.[1]
    check(url?.origin === app && token && !url.username && !url.password, 'Invalid invite for this app origin')
    body = { token, name: 'Gallery benchmark', email: email ?? randomBytes(12).toString('hex') + '@example.org',
      password: password ?? randomBytes(32).toString('base64url') }
  } else check(email && password, 'Supply --email and --password or --invite-url')
  // Use Chromium's resolver and cookie jar even on hosts without *.localhost DNS.
  await page.goto(app + '/api/auth/ok')
  check(new URL(page.url()).origin === app, 'Unexpected authentication origin')
  const status = await page.evaluate(async data => {
    const response = await fetch('/api/v1/auth/' + (data.token ? 'accept-invite' : 'sign-in'), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
      mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    return response.status
  }, body)
  check(status === 200, 'Browser authentication failed (HTTP ' + status + ')')
}

// Install before the app can capture requestAnimationFrame. Count fired callbacks,
// including those requested before the quiet interval. Never run a polling loop.
function instrument() {
  if (window !== window.top) return
  const native = window.requestAnimationFrame.bind(window)
  const probe = window.glimBench = { callbacks: 0, maxFrames: 0, mounts: 0, peakBlur: 0 }
  window.requestAnimationFrame = callback => native(time => {
    probe.callbacks++
    callback.call(window, time)
  })
  const seen = new WeakSet()
  new MutationObserver(() => {
    const frames = document.querySelectorAll('iframe')
    probe.maxFrames = Math.max(probe.maxFrames, frames.length)
    for (const frame of frames) {
      if (!seen.has(frame)) { probe.mounts++; seen.add(frame) }
    }
  }).observe(document, { childList: true, subtree: true })
  probe.scan = () => {
    let layers = 0
    for (const el of document.querySelectorAll('*')) {
      const style = getComputedStyle(el)
      if (!style.backdropFilter || style.backdropFilter === 'none') continue
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue
      const r = el.getBoundingClientRect()
      if (r.width && r.height && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight) layers++
    }
    probe.peakBlur = Math.max(probe.peakBlur, layers)
    return probe.peakBlur
  }
}

async function openGallery(page, app, motion = false) {
  const response = page.waitForResponse(res => {
    const url = new URL(res.url())
    return url.origin === app && url.pathname === '/api/v1/search' &&
      url.searchParams.get('mediaType') === (motion ? 'UI_MOTION' : null)
  })
  const [, search] = await Promise.all([
    page.goto(app + '/library' + (motion ? '?media=UI_MOTION' : ''), { waitUntil: 'domcontentloaded' }), response,
  ])
  check(search.ok(), 'Gallery search failed (HTTP ' + search.status() + ')')
  await page.locator('.gl-masonry article.gl-card').first().waitFor()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
}

async function prepareScroll(page) {
  await page.mouse.move(1, 1)
  // Let the real lookahead request the next cursor. Skeletons extend the masonry
  // temporarily, so only count settled rows toward the scroll distance.
  let previous = 0
  while (previous < page.viewportSize().height * 5) {
    const ready = await page.waitForFunction(old => {
      if (document.querySelector('.gl-library [role="alert"]')) return { failed: true }
      const gallery = document.querySelector('.gl-masonry[aria-busy="false"]')
      const end = !!document.querySelector('.gl-feed-end')
      if (gallery && (end || gallery.offsetHeight > old)) return { height: gallery.offsetHeight, end }
    }, previous, { polling: 50 })
    const state = await ready.jsonValue()
    await ready.dispose()
    check(!state.failed, 'Gallery page failed while preparing scroll')
    previous = state.height
    if (state.end || previous >= page.viewportSize().height * 5) break
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  }
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
  await page.waitForFunction(() => scrollY === 0 && !!document.querySelector('.gl-cell[data-index="0"]'))
  await sleep(500)
}

// Timestamp actual animation callbacks and check the scroll position on the
// next frame. Do not count a timer tick, an attempted scroll or idle rAF as FPS.
function scrollGallery(duration) {
  const gallery = document.querySelector('.gl-masonry')
  const travel = Math.min(innerHeight * 4, gallery.offsetHeight - innerHeight)
  const stats = { travel, peakCards: 0, peakElements: 0, recycled: false, timestamps: [], distance: 0 }
  if (travel <= 0) return stats
  const first = gallery.querySelector('.gl-cell[data-index]')
  const count = () => {
    stats.peakCards = Math.max(stats.peakCards, document.querySelectorAll('article.gl-card').length)
    stats.peakElements = Math.max(stats.peakElements, gallery.querySelectorAll('*').length)
    stats.recycled ||= !!first && !first.isConnected
  }
  const observer = new MutationObserver(count)
  observer.observe(gallery, { childList: true, subtree: true })
  count()
  window.glimBench.scan()
  return new Promise(resolve => {
    let nextScan = 1000
    const timeout = setTimeout(() => {
      observer.disconnect()
      stats.endTime = performance.now()
      resolve(stats)
    }, duration + 5000)
    function tick(ts) {
      const position = scrollY
      if (!stats.timestamps.length || position !== stats.distance) stats.timestamps.push(ts)
      stats.distance = position
      const elapsed = ts - stats.timestamps[0]
      if (elapsed >= nextScan) { window.glimBench.scan(); nextScan += 1000 }
      if (elapsed >= duration) {
        clearTimeout(timeout)
        // Count any terminal stall in elapsed time even if scrollY froze.
        stats.endTime = ts
        count()
        observer.disconnect()
        return resolve(stats)
      }
      // The requested position is first observable at the next refresh.
      const progress = Math.min(1, (elapsed + 1000 / 60) / duration)
      window.scrollTo({ top: travel * progress, behavior: 'instant' })
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

function frameStats({ timestamps, endTime = timestamps.at(-1), ...stats }) {
  check(timestamps.length > 1, 'Library cannot scroll. Load a larger gallery.')
  const deltas = timestamps.slice(1).map((time, i) => time - timestamps[i])
  const elapsedMs = endTime - timestamps[0]
  const dropped = deltas.reduce((n, dt) => n + Math.max(0, Math.round(dt * 60 / 1000) - 1),
    Math.round((endTime - timestamps.at(-1)) * 60 / 1000))
  deltas.sort((a, b) => a - b)
  return { ...stats, elapsedMs, frames: deltas.length, fps: deltas.length * 1000 / elapsedMs, dropped,
    p5FrameMs: deltas[Math.ceil(deltas.length * 0.05) - 1], p95FrameMs: deltas[Math.ceil(deltas.length * 0.95) - 1] }
}

async function metric(client, name) {
  const { metrics } = await client.send('Performance.getMetrics')
  const value = metrics.find(m => m.name === name)?.value
  check(Number.isFinite(value), 'Missing CDP metric ' + name)
  return value
}

async function idle(page, client) {
  await sleep(800) // let scroll-end timers and layout settle
  const read = () => page.evaluate(() => window.glimBench.callbacks)
  const callbacks = await read()
  const before = await metric(client, 'TaskDuration')
  await sleep(idleMs)
  const taskDurationDeltaMs = ((await metric(client, 'TaskDuration')) - before) * 1000
  return { idleMs, callbacks: await read() - callbacks, taskDurationDeltaMs, cpuPercent: taskDurationDeltaMs / idleMs * 100 }
}

async function filterFeedback(page) {
  // Time a real media toggle from click to the first painted pressed state,
  // separately from the server's full result-set latency.
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
  const button = page.locator('.gl-library .gl-seg button[aria-pressed="false"]').first()
  await button.evaluate(el => {
    el.addEventListener('click', event => {
      const observer = new MutationObserver(() => {
        if (el.getAttribute('aria-pressed') !== 'true') return
        observer.disconnect()
        requestAnimationFrame(() => requestAnimationFrame(() => {
          window.glimBench.feedback = performance.now() - event.timeStamp
        }))
      })
      observer.observe(el, { attributes: true, attributeFilter: ['aria-pressed'] })
    }, { once: true, capture: true })
  })
  await button.click()
  await page.waitForFunction(() => Number.isFinite(window.glimBench.feedback), null, { polling: 50, timeout: 3000 })
  return page.evaluate(() => window.glimBench.feedback)
}

async function hoverMotion(page, client, runnerUrl) {
  const points = () => page.evaluate(() => {
    const targets = []
    for (const el of document.querySelectorAll('article.gl-card .gl-canvas:has(.gl-motion-start, .gl-motion)')) {
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      if (el.contains(document.elementFromPoint(x, y))) targets.push({ x, y })
    }
    return targets
  })
  let targets = await points()
  for (let i = 0; targets.length < 2 && i < 8; i++) {
    await page.evaluate(() => scrollBy({ top: innerHeight / 2, behavior: 'instant' }))
    await sleep(200)
    targets = await points()
  }
  check(targets.length >= 2, 'Need at least two visible CODE motion cards with the sandbox enabled')
  const heap = {}
  let active = 0
  for (let step = 1; step <= 50; step++) {
    const target = targets[(step - 1) % targets.length]
    await page.mouse.move(target.x, target.y)
    await sleep(200)
    const current = await page.evaluate(({ x, y, runnerUrl }) => {
      const frame = document.elementFromPoint(x, y)?.closest('.gl-canvas')?.querySelector('.gl-motion iframe')
      const probe = window.glimBench
      probe.scan()
      return { count: document.querySelectorAll('iframe').length, peak: probe.maxFrames,
        running: frame?.src === runnerUrl && frame.sandbox.value === 'allow-scripts' }
    }, { ...target, runnerUrl })
    check(current.count <= 1 && current.peak <= 1, 'Multiple sandbox frames detected by hover #' + step)
    if (current.running) active++
    if ([5, 25, 50].includes(step)) {
      await client.send('HeapProfiler.collectGarbage')
      heap[step] = await metric(client, 'JSHeapUsedSize')
    }
  }
  const { maxFrames, mounts, peakBlur } = await page.evaluate(() => {
    const { maxFrames, mounts, peakBlur } = window.glimBench
    return { maxFrames, mounts, peakBlur }
  })
  return { active, maxFrames, mounts, peakBlur, heap, growthBytes: Math.max(heap[25], heap[50]) - heap[5],
    limitBytes: Math.max(8 * MiB, heap[5] * 0.25) }
}

function gates({ scroll, quiet, feedbackMs, blur, hover, runnerLoads }) {
  const failures = []
  if (scroll.fps < 57) failures.push('Scroll below 57 FPS')
  if (scroll.distance < scroll.travel * 0.9 || !scroll.recycled) failures.push('Insufficient virtual scroll or no cell recycling')
  if (scroll.peakCards >= 1000 || scroll.peakElements >= 1000) failures.push('Gallery reached 1000 DOM elements')
  if (quiet.callbacks !== 0) failures.push('Idle animation callbacks')
  if (quiet.cpuPercent < 0 || quiet.cpuPercent >= 5) failures.push('Idle CPU outside [0,5)%')
  if (!(feedbackMs >= 0 && feedbackMs <= 100)) failures.push('Filter feedback > 100 ms')
  if (blur > 3) failures.push('More than 3 visible backdrop filters')
  if (!runnerLoads || hover.active !== 50 || hover.mounts < 50 || hover.maxFrames !== 1)
    failures.push('Expected one fresh live runner at each hover')
  if (hover.growthBytes > hover.limitBytes) failures.push('Excessive post-GC heap growth')
  return failures
}

async function measure(browser, app, runnerUrl, size, args) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1, reducedMotion: 'no-preference' })
  page.setDefaultTimeout(15000)
  const client = await page.context().newCDPSession(page)
  await client.send('Performance.enable')
  await client.send('HeapProfiler.enable')
  await page.addInitScript(instrument)
  await authenticate(page, app, args)
  await openGallery(page, app)
  await prepareScroll(page)
  const scroll = frameStats(await page.evaluate(scrollGallery, scrollMs))
  const quiet = await idle(page, client)
  const galleryBlur = await page.evaluate(() => window.glimBench.scan())
  const feedbackMs = await filterFeedback(page)
  let runnerLoads = 0
  page.on('response', res => {
    if (res.url() === runnerUrl && res.ok() && res.request().isNavigationRequest()) runnerLoads++
  })
  await openGallery(page, app, true)
  const hover = await hoverMotion(page, client, runnerUrl)
  const blur = Math.max(galleryBlur, hover.peakBlur)
  const data = { viewport: size, scroll, quiet, feedbackMs, hover, runnerLoads, blur }
  report({ ...data, failures: gates(data) }, ['Metric', 'Measured', 'Gate'], [
    ['Scroll FPS / dropped', scroll.fps.toFixed(2) + ' / ' + scroll.dropped, '≥57 FPS'],
    ['Frame P5 / P95 ms', scroll.p5FrameMs.toFixed(2) + ' / ' + scroll.p95FrameMs.toFixed(2), '—'],
    ['Peak cards / gallery elements', scroll.peakCards + ' / ' + scroll.peakElements, '<1000'],
    ['Idle callbacks / CPU', quiet.callbacks + ' / ' + quiet.cpuPercent.toFixed(4) + '%', '0 / <5%'],
    ['Filter feedback', feedbackMs.toFixed(2) + ' ms', '≤100 ms'],
    ['Successful hovers / peak frames', hover.active + ' / ' + hover.maxFrames, '50 / 1'],
    ['Heap MiB #5 / #25 / #50', Object.values(hover.heap).map(n => (n / MiB).toFixed(2)).join(' / '),
      'growth ≤' + (hover.limitBytes / MiB).toFixed(2) + ' MiB'],
    ['Peak backdrop filters', blur, '≤3'],
  ])
}

async function main(args) {
  const app = origin(args['app-origin'] ?? 'http://glim.localhost:8080')
  const sandbox = origin(args['sandbox-origin'] ?? 'http://glim-sandbox.localhost:8080')
  const size = viewport(args.viewport ?? '3840x2160')
  const { validateSandboxOrigin } = await import('../apps/web/src/components/sandbox/sandbox-config.ts')
  const config = validateSandboxOrigin(app, sandbox)
  check(config.enabled, 'Sandbox origin rejected by Glim: ' + config.reason)
  // Node resolution from the sandbox workspace also searches root node_modules.
  const { chromium } = runnerRequire('playwright')
  if (args['dry-run']) {
    assert.equal(typeof chromium.launch, 'function')
    assert.throws(() => viewport('0x0'))
    const scroll = frameStats({ timestamps: Array.from({ length: 181 }, (_, i) => i * 1000 / 60),
      distance: 3600, travel: 3600, recycled: true, peakCards: 30, peakElements: 850 })
    assert.equal(scroll.fps, 60)
    assert.equal(frameStats({ timestamps: [0, 1000 / 60, 50] }).dropped, 1)
    const good = { scroll, quiet: { callbacks: 0, cpuPercent: 4.99 }, feedbackMs: 100, blur: 3,
      hover: { active: 50, mounts: 50, maxFrames: 1, growthBytes: 1, limitBytes: 1 }, runnerLoads: 50 }
    assert.deepEqual(gates(good), [])
    assert.equal(gates({ ...good, scroll: { ...scroll, fps: 56, recycled: false, peakCards: 1000 },
      quiet: { callbacks: 1, cpuPercent: 5 }, feedbackMs: 101, blur: 4,
      hover: { ...good.hover, maxFrames: 2, growthBytes: 2 } }).length, 9)
    return console.log('Offline checks passed: Playwright, origins, frame timing, idle, hover, heap and CSS gates.')
  }
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  }).catch(() => { throw new BenchError('Chromium launch failed. Check PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH or Playwright installation.') })
  try {
    await measure(browser, app, config.runnerUrl, size, args)
  } finally {
    await browser.close()
  }
}

if (import.meta.main) await cli(help, ['app-origin', 'sandbox-origin', 'viewport', 'email', 'password', 'invite-url'], [], main)
