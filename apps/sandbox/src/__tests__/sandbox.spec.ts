import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { compileAndEvaluateMotionCode as compile, DisallowedImportError } from '../whitelist.js'
import { isHostMessage, isInitMessage, isSandboxMessage, listenForInit } from '../protocol.js'

describe('TSX motion compiler', () => {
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
      const size: number = 21
      if (!createRoot || !createPortal || !animate || gsap !== named || !gsap.to || motion !== legacy) {
        throw Error('Missing module')
      }
      export default function Example() {
        return <motion.section><Star size={size} />Motion</motion.section>
      }
    `)
    expect(renderToStaticMarkup(createElement(Demo))).toMatch(/<section.*<svg.*width="21".*Motion/s)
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

  it.each([
    "import axios from 'axios'", "import 'node:fs'", "import 'https://evil.test/x.js'",
    "import type { Result } from 'axios'", "export { x } from './secret'",
    "export * from 'react/jsx-runtime'", "require('constructor')", "require('__proto__')",
    "require('react/file')", "require('react' + '/other')", 'require(name)',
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
    for (const message of [render, { type: 'pause' }, { type: 'resume' }, { type: 'dispose' }]) {
      expect(isHostMessage(message)).toBe(true)
      expect(isSandboxMessage(message)).toBe(false)
    }
    for (const message of [
      { type: 'ready', nonce: 'abc' }, { type: 'rendered', durationMs: 0.2 },
      { type: 'error', code: 'RUNTIME_ERROR', message: 'failed' },
      { type: 'csp-violation', blockedURI: 'data', violatedDirective: 'img-src' },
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
