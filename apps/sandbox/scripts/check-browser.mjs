// Run after vite build. Use --static for the artifact and host-bundle checks only.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'vite'

const base = new URL('../', import.meta.url)
const app = 'http://glim.localhost:8080'
const runner = 'http://glim-sandbox.localhost:8080'
const html = await readFile(new URL('dist/runner.html', base), 'utf8')
assert.deepEqual(await readdir(new URL('dist/', base)), ['runner.html'])
const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)]
assert.equal(scripts.length, 1)
const hash = createHash('sha256').update(scripts[0][1]).digest('base64')
assert.ok(html.includes(`script-src 'sha256-${hash}' 'unsafe-eval'`))
for (const directive of ['default-src', 'connect-src', 'worker-src', 'frame-src', 'object-src', 'form-action', 'base-uri']) {
  assert.ok(html.includes(`${directive} 'none'`))
}
assert.doesNotMatch(html.replace(scripts[0][0], ''), /<(?:script|link)\b|@import\s/i)
assert.doesNotMatch(html, /(?:url\(|@import\s+(?:url\()?|\b(?:src|href)\s*=)\s*["']?https?:\/\//i)
console.log('Verified single inline runner, CSP digest and zero external resource references.')

const entry = fileURLToPath(new URL('check-host.js', base))
const host = await build({
  configFile: false,
  root: fileURLToPath(base),
  logLevel: 'error',
  esbuild: { jsx: 'automatic' },
  plugins: [{
    name: 'test-host',
    resolveId(id) { if (id === entry) return entry },
    load(id) {
      if (id !== entry) return
      return `
        import { createElement } from 'react'
        import { createRoot } from 'react-dom/client'
        import { MotionSandbox, singleActiveSandbox } from '../web/src/components/sandbox/index.ts'
        import { playbackCoordinator } from '../web/src/lib/playback/coordinator.ts'
        const root = createRoot(document.getElementById('host'))
        window.playback = playbackCoordinator
        window.events = []
        window.pauseAll = () => singleActiveSandbox.pauseAll()
        window.show = (motionCode, options = {}) => root.render([0, 1].map(i => createElement(MotionSandbox, {
          key: i, className: 'card', sandboxOrigin: '${runner}', motionKind: 'CODE', motionCode,
          onEvent: event => window.events.push(event), ...options,
        })))
      `
    },
  }],
  build: { write: false, rollupOptions: { input: entry, output: { inlineDynamicImports: true } } },
})
const chunk = host.output[0]
assert.equal(chunk.type, 'chunk')
assert.ok(!Object.keys(chunk.modules).some(id => /\/sucrase\/|\/gsap\/|\/sandbox\/src\/(runner|whitelist|capture)\./.test(id)))
console.log('Verified the host bundle excludes the evaluator, Sucrase and GSAP.')
if (process.argv.includes('--static')) process.exit(0)

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  const unexpected = []
  // Fulfill the two sites in memory. Never forward even an unexpected request.
  await page.route('**/*', async route => {
    const url = route.request().url()
    if (url === app + '/') return route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': `frame-src ${runner}; object-src 'none'; base-uri 'self'` },
      body: '<!doctype html><style>.card{height:260px}body{height:300vh}</style><div id="host"></div><script src="/host.js"></script>',
    })
    if (url === app + '/host.js') return route.fulfill({ contentType: 'text/javascript', body: chunk.code })
    if (url === runner + '/runner.html') {
      assert.equal(route.request().headers().referer, undefined)
      return route.fulfill({
        contentType: 'text/html; charset=utf-8', body: html,
        headers: { 'Content-Security-Policy': `frame-ancestors ${app}` },
      })
    }
    unexpected.push(url)
    return route.abort()
  })
  await page.goto(app)
  const code = `
    import React from 'react'
    import { motion } from 'motion/react'
    import { gsap } from 'gsap'
    import { Star } from 'lucide-react'
    export default function Preview() {
      const label: string = gsap.to ? 'Local' : 'Missing'
      return <motion.div id="demo" className="p-4"><Star/>{label}</motion.div>
    }
  `
  const cards = page.locator('.card')
  const frames = page.locator('iframe')
  const stage = page.frameLocator('iframe')
  await page.evaluate(() => window.show(`
    import { gsap } from 'gsap'
    window.readTicker = () => gsap.ticker.frame
    window.wakeTicker = () => gsap.to({ x: 0 }, { x: 1, duration: 1 })
    export default () => <canvas />
  `))
  await cards.first().hover()
  await stage.locator('canvas').waitFor()
  await page.waitForFunction(() => window.events.some(event => event.type === 'rendered'))
  const canvas = page.frames().find(frame => frame.url() === runner + '/runner.html')
  assert.deepEqual(await canvas.evaluate(async () => {
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const start = window.readTicker()
    await nextFrame()
    await nextFrame()
    const asleep = window.readTicker() === start
    const compiled = [...document.head.querySelectorAll('style')].some(el => el.textContent.includes('tailwindcss v'))
    window.wakeTicker()
    await nextFrame()
    await nextFrame()
    return [asleep, compiled, window.readTicker() > start]
  }), [true, false, true])
  console.log('Verified canvas startup skips Tailwind and GSAP wakes only on tween creation.')
  await page.evaluate(code => window.show(code), code)
  await cards.first().hover()
  await stage.locator('#demo').waitFor()
  assert.equal(await frames.count(), 1)
  assert.equal(await frames.getAttribute('sandbox'), 'allow-scripts')
  assert.equal(await frames.getAttribute('referrerpolicy'), 'no-referrer')
  assert.equal(await stage.locator('#demo').innerText(), 'Local')
  await stage.locator('svg').waitFor()
  const child = page.frames().find(frame => frame.url() === runner + '/runner.html')
  await child.waitForFunction(() => getComputedStyle(document.querySelector('#demo')).paddingTop === '16px')
  assert.deepEqual(await child.evaluate(() => {
    const denied = fn => { try { fn(); return false } catch { return true } }
    return [origin, denied(() => localStorage.length), denied(() => document.cookie), denied(() => parent.document)]
  }), ['null', true, true, true])
  await page.evaluate(code => window.show(code, { paused: true }), code)
  await stage.locator('html[data-paused="true"]').waitFor()
  await page.evaluate(code => window.show(code, { paused: false, theme: 'light' }), code)
  await stage.locator('html[data-paused="false"][data-theme="light"]').waitFor()
  await page.evaluate(() => window.show("export default function Demo() { throw Error('demo failure') }"))
  await stage.getByRole('alert').waitFor()
  await page.waitForFunction(() => window.events.some(event => event.code === 'RUNTIME_ERROR'))
  await page.evaluate(() => window.show(`
    fetch('https://blocked.invalid/').catch(() => {})
    export default () => <img src="https://blocked.invalid/image" />
  `))
  await page.waitForFunction(() => ['connect-src', 'img-src'].every(directive =>
    window.events.some(event => event.type === 'csp-violation' && event.violatedDirective === directive)))
  // A frame navigating itself is governed by the parent document's frame-src.
  // Require the browser's enforcement event before checking intercepted requests.
  await page.evaluate(() => {
    document.addEventListener('securitypolicyviolation', event => {
      if (event.isTrusted && event.disposition === 'enforce' && event.effectiveDirective === 'frame-src'
        && /^https:\/\/exfil\.invalid(?:\/|$)/.test(event.blockedURI)) window.navigationBlocked = true
    })
    window.show(`
      window.location.href = 'https://exfil.invalid/leak'
      export default () => null
    `)
  })
  await page.waitForFunction(() => window.navigationBlocked === true)
  assert.deepEqual(unexpected, [], 'frame navigation must be blocked before network interception')
  console.log('Verified parent frame-src blocked sandbox navigation before any outbound request.')
  await page.evaluate(code => window.show(code), code)
  await cards.nth(1).hover()
  await stage.locator('#demo').waitFor()
  assert.equal(await frames.count(), 1)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await frames.waitFor({ state: 'detached' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await cards.first().hover()
  await page.waitForTimeout(200)
  assert.equal(await frames.count(), 0)
  await cards.first().getByRole('button', { name: 'Play preview', exact: true }).click()
  await stage.locator('#demo').waitFor()
  await page.evaluate(() => window.pauseAll())
  await frames.waitFor({ state: 'detached' })
  await page.mouse.move(1, 1)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(code => {
    window.loadCount = 0
    window.show(null, {
      mode: 'hover', compact: true, preview: 'Static cover',
      renderWithCode(frame) { window.loadCount++; return frame(code) },
    })
  }, code)
  await page.waitForFunction(() => document.querySelector('.card')?.textContent === 'Static cover')
  assert.equal(await frames.count(), 0)
  assert.equal(await page.evaluate(() => window.loadCount), 0)
  await cards.first().hover()
  await cards.first().locator('iframe[data-rendered="true"]').waitFor()
  assert.equal(await frames.count(), 1)
  assert.ok((await cards.first().textContent()).includes('Static cover'))
  await page.evaluate(() => window.playback.enterDetailMutex('detail'))
  await frames.waitFor({ state: 'detached' })
  await cards.nth(1).hover()
  await page.waitForTimeout(200)
  assert.equal(await frames.count(), 0)
  await page.evaluate(() => window.playback.exitDetailMutex('detail'))
  await cards.first().hover()
  await cards.first().locator('iframe[data-rendered="true"]').waitFor()
  await page.mouse.move(1, 1)
  await frames.waitFor({ state: 'detached' })
  assert.deepEqual(unexpected, [])
  console.log('Verified opaque frame, local rendering, playback, errors, CSP, single ownership and teardown.')
} finally {
  await browser.close()
}
