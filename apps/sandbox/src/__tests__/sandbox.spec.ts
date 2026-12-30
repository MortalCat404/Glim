import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { compileAndEvaluateMotionCode as compile, DisallowedImportError } from '../whitelist.js'
import { isHostMessage, isInitMessage, isSandboxMessage, listenForInit } from '../protocol.js'

describe('TSX motion compiler', () => {
  it('limits lucide-react to the curated UI and playback icons', () => {
    const Demo = compile(`
      const icons = require('lucide-react')
      const { Play, Pause, RotateCcw, Sparkles, Star, Loader2, BarChart3 } = icons
      export default () => <div data-count={Object.keys(icons).length}>
        <Play/><Pause/><RotateCcw/><Sparkles/><Star/><Loader2/><BarChart3/>
      </div>
    `)
    const html = renderToStaticMarkup(createElement(Demo))
    expect(html.match(/<svg/g)).toHaveLength(7)
    expect(Number(html.match(/data-count="(\d+)"/)?.[1])).toBeLessThanOrEqual(150)
  })

  it('resolves the complete local whitelist and transforms TSX, JSX and ESM', () => {
    const Demo = compile(`
      import React from 'react'
      import { createPortal } from 'react-dom'
      import { createRoot } from 'react-dom/client'
      import { animate } from 'motion'
      import { motion } from 'motion/react'
      import { motion as legacy } from 'framer-motion'
      import gsap, { gsap as named } from 'gsap'
      import { Star } from 'lucide-react'
      import { cn } from '@/lib/utils'
      import clsx from 'clsx'
      import { twMerge } from 'tailwind-merge'
      const size: number = 21
      if (!createRoot || !createPortal || !animate || gsap !== named || !gsap.to || motion !== legacy) {
        throw Error('Missing module')
      }
      const cls = twMerge(cn('base', ['nested', false && 'skip'], { active: true, off: false }), clsx('tail'))
      export default function Example() {
        return <motion.section className={cls}><Star size={size} />Motion</motion.section>
      }
    `)
    expect(renderToStaticMarkup(createElement(Demo))).toMatch(/<section class="base nested active tail".*<svg.*width="21".*Motion/s)
  })

  it.each(['Demo', 'App', 'Preview', 'MotionDemo', 'Other'])('resolves %s', name => {
    const Component = compile(`export const ${name} = () => <p>Hello</p>`)
    expect(renderToStaticMarkup(createElement(Component))).toBe('<p>Hello</p>')
  })

  it('selects the default over named exports and ignores strings, comments and JSX text', () => {
    const Component = compile(`
      // require('axios')
      export function Demo() { return null }
      export default () => <p>import('axios'){"require('axios')"}</p>
    `)
    expect(renderToStaticMarkup(createElement(Component))).toContain('import(')
  })

  it('resolves named forwardRef/memo components, skips helper functions, and prefers Demo wrappers', () => {
    const Forwarded = compile(`
      import * as React from 'react'
      export const helper = () => 'not-a-component'
      export const ReceiptPrinter = React.forwardRef<HTMLDivElement>((_p, ref) => <div ref={ref}>Receipt</div>)
    `)
    expect(renderToStaticMarkup(createElement(Forwarded))).toBe('<div>Receipt</div>')

    const Memoized = compile(`
      import * as React from 'react'
      export const buttonVariants = () => 'btn'
      export const MemoCard = React.memo(() => <section>Memo</section>)
    `)
    expect(renderToStaticMarkup(createElement(Memoized))).toBe('<section>Memo</section>')

    const PreferredDemo = compile(`
      export function ReceiptPrinter() { return <article>Raw</article> }
      export function ReceiptPrinterDemo() { return <main><ReceiptPrinter /></main> }
    `)
    expect(renderToStaticMarkup(createElement(PreferredDemo))).toBe('<main><article>Raw</article></main>')
  })

  it('supports unlisted lucide icons via fallback, cva, motion/react-client, next-themes, Slot, shadcn primitives and require properties', () => {
    const Demo = compile(`
      "use client"
      import * as React from 'react'
      import * as motionClient from 'motion/react-client'
      import * as mMini from 'motion/react-m'
      import { Printer, Receipt, Star } from 'lucide-react'
      import { cva, type VariantProps } from 'class-variance-authority'
      import { useTheme } from 'next-themes'
      import { useReducedMotion } from '@/lib/use-reduced-motion'
      import { Button } from '@/components/ui/button'
      import { Card, CardContent } from '@/components/ui/card'
      import { Badge } from '@/components/ui/badge'
      import { Slot } from '@radix-ui/react-slot'
      import Link from 'next/link'

      interface Meta { require?: boolean }
      const cfg: Meta = { require: true }
      const pill = cva('pill', {
        variants: { tone: { ok: 'is-ok', warn: 'is-warn' }, active: { true: 'is-on' } },
        defaultVariants: { tone: 'ok' },
        compoundVariants: [{ tone: 'ok', active: true, className: 'is-combo' }],
      })
      type PillProps = VariantProps<typeof pill>
      const extra: PillProps = { active: true }

      export default function KitchenSink() {
        const { theme } = useTheme()
        const reduced = useReducedMotion()
        return (
          <Card>
            <CardContent>
              <motionClient.div className={pill(extra)} data-theme={theme} data-req={String(cfg.require)} data-reduced={String(Boolean(reduced))}>
                <mMini.span>Mini</mMini.span>
                <Star size={16} />
                <Printer size={18} />
                <Receipt size={18} />
                <Badge variant="outline">v1</Badge>
                <Slot className="slotted"><Link href="/x">Go</Link></Slot>
                <Button variant="secondary" size="sm">Print</Button>
              </motionClient.div>
            </CardContent>
          </Card>
        )
      }
    `)
    const html = renderToStaticMarkup(createElement(Demo))
    expect(html).toContain('class="pill is-ok is-on is-combo"')
    expect(html).toContain('data-req="true"')
    expect(html).toContain('data-lucide-fallback="Printer"')
    expect(html).toContain('data-lucide-fallback="Receipt"')
    expect(html.match(/<svg/g)).toHaveLength(3)
    expect(html).toContain('<a href="/x" class="slotted">Go</a>')
    expect(html).toContain('<button type="button"')
  })

  it.each([
    "import axios from 'axios'", "import 'node:fs'", "import 'https://evil.test/x.js'",
    "import type { Result } from 'axios'", "export { x } from './secret'",
    "export * from 'react/jsx-runtime'", "require('constructor')", "require('__proto__')",
    "require('react/file')", "require('react' + '/other')", 'require(name)',
    'const x = { require }', 'const r = require',
    "import { ReceiptPrinter } from '@/components/ui/receipt-printer'",
    "import('https://evil.test')", "import /* comment */ ('react')", 'import(variable)',
    "function Demo(){ return require('./secret') }", "const x = () => import('axios')",
  ])('rejects %s before module evaluation', expression => {
    const run = () => compile(`throw Error('ran before scan'); ${expression}`)
    expect(run).toThrow(DisallowedImportError)
    expect(run).toThrow(expect.objectContaining({ code: 'DISALLOWED_IMPORT' }))
  })

  it('also rejects non-whitelisted modules through the runtime resolver', () => {
    expect(() => compile("const load = arguments[0]; load('fs')"))
      .toThrow(expect.objectContaining({ code: 'DISALLOWED_IMPORT' }))
  })

  it('applies the 512 KiB limit to the UTF-8 bytes, including whitespace', () => {
    const prefix = 'export default () => null //'
    const fit = prefix + ' '.repeat(512 * 1024 - prefix.length)
    expect(compile(fit)).toBeTypeOf('function')
    for (const source of [fit + ' ', '动'.repeat(180_000)]) {
      expect(() => compile(source)).toThrow(expect.objectContaining({ code: 'CODE_TOO_LARGE' }))
    }
  })

  it.each([
    ['   ', 'COMPILE_ERROR'], ['export default (', 'COMPILE_ERROR'],
    ['export const answer = 42', 'NO_COMPONENT'], ["throw Error('failed')", 'RUNTIME_ERROR'],
  ])('diagnoses %s', (code, expected) => {
    expect(() => compile(code)).toThrow(expect.objectContaining({ code: expected }))
  })
})

describe('wire protocol', () => {
  const init = { type: 'glim:sandbox:init', nonce: 'abc-123' }
  const render = { type: 'render', code: 'example', theme: 'light', reducedMotion: false }

  it('accepts exact, direction-specific shapes', () => {
    expect(isInitMessage(init)).toBe(true)
    for (const message of [render, { type: 'pause' }, { type: 'resume' }, { type: 'dispose' }, { type: 'capture', requestId: 'cap-1' }]) {
      expect(isHostMessage(message)).toBe(true)
      expect(isSandboxMessage(message)).toBe(false)
    }
    for (const message of [
      { type: 'ready', nonce: 'abc' }, { type: 'rendered', durationMs: 0.2 },
      { type: 'error', code: 'RUNTIME_ERROR', message: 'failed' },
      { type: 'csp-violation', blockedURI: 'data', violatedDirective: 'img-src' },
      { type: 'captured', requestId: 'cap-1', mimeType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) },
      { type: 'capture-failed', requestId: 'cap-1', message: 'not ready' },
    ]) {
      expect(isSandboxMessage(message)).toBe(true)
      expect(isHostMessage(message)).toBe(false)
    }
  })

  it('rejects malformed or extended payloads', () => {
    for (const value of [
      null, [], 'pause', {}, init.type, { ...init, nonce: '' }, { ...init, extra: 1 },
      { ...render, theme: 'blue' }, { ...render, reducedMotion: 0 }, { ...render, code: 1 },
      { ...render, userId: 'not-for-the-frame' }, { type: 'pause', code: 'x' },
      { type: 'ready', nonce: 123 }, { type: 'ready', nonce: 'abc', other: true },
      { type: 'rendered', durationMs: NaN }, { type: 'rendered', durationMs: -1 },
      { type: 'rendered', durationMs: Infinity }, { type: 'error', code: 'OTHER', message: 'x' },
      { type: 'error', code: 'NO_COMPONENT', message: 12 },
      { type: 'csp-violation', blockedURI: 'x' }, Object.create({ type: 'dispose' }),
      { type: 'capture', requestId: '' }, { type: 'capture', requestId: 'ok', extra: 1 },
      { type: 'captured', requestId: 'ok', mimeType: 'image/svg+xml', bytes: new Uint8Array([1]) },
      { type: 'captured', requestId: 'ok', mimeType: 'image/png', bytes: new Uint8Array(0) },
      { type: 'capture-failed', requestId: 'ok', message: 123 },
    ]) {
      expect(isInitMessage(value)).toBe(false)
      expect(isHostMessage(value)).toBe(false)
      expect(isSandboxMessage(value)).toBe(false)
    }
  })
})

it('binds exactly one port to the parent of an opaque document, ignoring forged or repeated init', () => {
  const echoes: unknown[] = []
  const parent = { postMessage: (...args: unknown[]) => echoes.push(args) }
  const target = Object.assign(new EventTarget(), { parent, origin: 'https://runner.example' })
  const channel = new MessageChannel()
  const bound: MessagePort[] = []
  const data = { type: 'glim:sandbox:init', nonce: 'challenge' }
  const origin = 'https://app.example'
  function send(source: unknown, ports: MessagePort[]) {
    target.dispatchEvent(Object.assign(new Event('message'), { source, data, ports, origin }))
  }
  try {
    listenForInit(target as unknown as Window, port => bound.push(port))
    send(parent, [channel.port1])
    target.origin = 'null'
    send({}, [channel.port1])
    send(parent, [])
    send(parent, [channel.port1, channel.port2])
    expect(bound).toHaveLength(0)
    send(parent, [channel.port1])
    send(parent, [channel.port2])
    expect(bound).toEqual([channel.port1])
    expect(echoes).toEqual([[{ type: 'ready', nonce: 'challenge' }, origin]])
  } finally {
    channel.port1.close()
    channel.port2.close()
  }
})
