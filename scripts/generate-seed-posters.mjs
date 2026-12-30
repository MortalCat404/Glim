// Build-time only. The sole input is the reviewed, redistributable source tree.
// Never read asset code from a database, file argument or user-supplied URL.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { tsImport } from 'tsx/esm/api'

const { PUBLIC_MOTION_DEMOS: demos } = await tsImport('../packages/db/seed/public/motion-demos.ts', import.meta.url)
const web = new URL('../apps/web/', import.meta.url)
const directory = new URL('public/seed-posters/', web)
const manifest = new URL('src/features/library/seed-posters.json', web)
const sharp = createRequire(new URL('../apps/worker/package.json', import.meta.url))('sharp')
const viewport = { width: 480, height: 360 }
const digest = value => createHash('sha256').update(value).digest('hex')

// Bundle the real host bridge, including both nonce checks. Serve only these two
// origins in memory. Each snippet gets a fresh, opaque, allow-scripts-only frame.
async function chromiumRenderer() {
  const { chromium } = await import('playwright')
  const { build } = await import(createRequire(new URL('package.json', web)).resolve('vite'))
  const runner = await readFile(new URL('../apps/sandbox/dist/runner.html', import.meta.url))
  const host = 'https://glim.invalid/'
  const runnerUrl = 'https://glim-sandbox.invalid/runner.html'
  const bridge = await build({
    configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, lib: {
      entry: fileURLToPath(new URL('src/components/sandbox/SandboxFrame.tsx', web)),
      name: 'Bridge', formats: ['iife'],
    } },
  })
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH })
  try {
    // Headless Chrome on macOS shrinks cross-site sandboxed OOPIFs by 1/DPR when deviceScaleFactor > 1.
    const page = await browser.newPage({
      viewport,
      reducedMotion: 'reduce',
      deviceScaleFactor: process.platform === 'darwin' ? 1 : 2,
    })
    await page.route('**/*', route => {
      const url = route.request().url()
      if (url === host) return route.fulfill({
        contentType: 'text/html', body: '<!doctype html><body style="margin:0"></body>',
        headers: { 'Content-Security-Policy': 'frame-src https://glim-sandbox.invalid' },
      })
      if (url === runnerUrl) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: runner })
      return route.abort()
    })
    await page.addInitScript(() => {
      window.plates = []
      window.Image = class extends Image { constructor() { super(); window.plates.push(this) } }
    })
    await page.goto(host)
    await page.addScriptTag({ content: bridge[0].output[0].code })
    return {
      close: () => browser.close(),
      async render({ motionCode }) {
        await page.evaluate(({ runnerUrl, motionCode }) => new Promise((resolve, reject) => {
          window.connection?.close()
          const frame = document.createElement('iframe')
          frame.sandbox.add('allow-scripts')
          frame.referrerPolicy = 'no-referrer'
          frame.style.cssText = 'display:block;border:0;width:100vw;height:100vh'
          frame.src = runnerUrl
          const timer = setTimeout(() => reject(Error('No still frame')), 10_000)
          window.connection = window.Bridge.connectSandbox(frame, {
            runnerUrl, code: motionCode, reducedMotion: true, theme: 'dark',
            onEvent(event) {
              clearTimeout(timer)
              if (event.type === 'rendered') resolve()
              else reject(Error(event.code ?? event.type))
            },
          }, () => reject(Error('Handshake failed')))
          document.body.replaceChildren(frame)
        }), { motionCode, runnerUrl })
        await page.frame({ url: runnerUrl }).evaluate(async () => {
          await Promise.all(window.plates.map(img => img.decode()))
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        })
        return page.screenshot({ scale: 'device' })
      },
    }
  } catch (error) {
    await browser.close()
    throw error
  }
}

// Offline alternative for build environments without Chromium. This is a
// renderer for trusted repository fixtures only, NOT a sandbox for snippets.
async function skiaRenderer() {
  const { createCanvas, Image } = createRequire(import.meta.url)('@napi-rs/canvas')
  const { runInNewContext } = await import('node:vm')
  const { default: ts } = await import('typescript')
  const events = { addEventListener() {} }
  function surface(width, height) {
    const canvas = createCanvas(width, height)
    const ctx = canvas.getContext('2d')
    const font = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ctx), 'font')
    // Skia's CSS parser reads non-standard weights such as 950 as pixel sizes.
    Object.defineProperty(ctx, 'font', {
      get: font.get,
      set(value) {
        font.set.call(this, value.replace(/^(\d{3}) (?=\d)/,
          (_, weight) => Math.min(900, Math.round(Number(weight) / 100) * 100) + ' '))
      },
    })
    return canvas
  }
  return {
    close() {},
    async render({ code, motionCode }) {
      const canvas = surface(960, 720)
      const plates = []
      const source = ts.transpileModule(motionCode, {
        fileName: code + '.tsx', compilerOptions: {
          jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023,
        },
      }).outputText
      runInNewContext(source + '\nexports.default()', {
        exports: {}, React: { createElement() {} },
        require(name) {
          assert.equal(name, 'react')
          return { useRef: () => ({ current: canvas }), useEffect: effect => effect() }
        },
        window: { ...events, devicePixelRatio: 2, innerWidth: viewport.width, innerHeight: viewport.height },
        document: {
          ...events, documentElement: { dataset: { reducedMotion: 'true' } },
          createElement(tag) { assert.equal(tag, 'canvas'); return surface(300, 150) },
        },
        Image: class extends Image { constructor() { super(); plates.push(this) } },
        MutationObserver: class { observe() {} }, AbortController, cancelAnimationFrame() {},
        matchMedia: () => ({ ...events, matches: true }), performance: { now: () => 0 },
      }, { timeout: 5000, contextCodeGeneration: { strings: false, wasm: false } })
      await Promise.all(plates.map(plate => plate.decode()))
      return canvas.toBuffer('image/png')
    },
  }
}

assert.equal(demos.length, 264)
assert.equal(new Set(demos.map(d => d.code)).size, demos.length)
const verify = process.argv.includes('--verify')
const previous = JSON.parse(await readFile(manifest, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error
  return '{}'
}))
const renderer = verify ? null : await (process.argv.includes('--skia') ? skiaRenderer() : chromiumRenderer())
const posters = {}
let total = 0
try {
  if (!verify) await mkdir(directory, { recursive: true })
  for (const demo of demos) {
    const { code, motionCode } = demo
    assert.match(code, /^A-\d+$/)
    // Preserve only the reviewed pre-optimization hash for existing installations.
    // Future edits must never implicitly enroll the previous version.
    const legacy = previous[code]?.[1]
    if (legacy !== undefined) assert.match(legacy, /^[a-f0-9]{64}$/)
    posters[code] = [digest(motionCode), ...(legacy ? [legacy] : [])]
    const path = new URL(code + '.webp', directory)
    try {
      const bytes = verify ? await readFile(path) : await sharp(await renderer.render(demo))
        .resize(viewport).flatten({ background: demo.dominantColors[0] }).webp({ quality: 85, effort: 5 }).toBuffer()
      const image = sharp(bytes)
      const { width, height, format } = await image.metadata()
      assert.deepEqual({ width, height, format }, { ...viewport, format: 'webp' })
      assert.ok((await image.stats()).channels.some(channel => channel.stdev > 2), 'Empty still')
      if (!verify) await writeFile(path, bytes)
      total += bytes.length
    } catch (error) { throw new Error(code + ' poster failed', { cause: error }) }
  }
} finally { await renderer?.close() }
assert.deepEqual((await readdir(directory)).filter(s => s.endsWith('.webp')).sort(),
  demos.map(d => d.code + '.webp').sort())
if (verify) assert.deepEqual(previous, posters)
else await writeFile(manifest, JSON.stringify(posters, null, 2) + '\n')
console.log('Verified %d WebP seed posters at 480×360, %d bytes.', demos.length, total)
