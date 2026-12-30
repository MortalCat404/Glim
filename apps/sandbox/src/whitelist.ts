import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as Motion from 'motion'
import * as MotionReact from 'motion/react'
import * as GSAP from 'gsap'
import { transform } from 'sucrase'
import { parse } from 'sucrase/dist/parser/index.js'
import { TokenType } from 'sucrase/dist/parser/tokenizer/types.js'
import type { SandboxErrorCode } from './protocol.js'
import {
  clsx, cva, lucideModule, motionClientModule, motionMiniModule, NextImage, NextLink,
  Slot, Slottable, ThemeProvider, uiPrimitiveModules, useTheme,
} from './shims.js'

const cnUtils = { cn: clsx, clsx, default: clsx, __esModule: true }
const reducedMotionUtils = {
  useReducedMotion: MotionReact.useReducedMotion,
  default: MotionReact.useReducedMotion,
  __esModule: true,
}

const modules = new Map<string, object>([
  ['react', React],
  ['react-dom', ReactDOM],
  ['react-dom/client', ReactDOMClient],
  ['motion', Motion],
  ['motion/react', MotionReact],
  ['framer-motion', MotionReact],
  ['motion/react-client', motionClientModule],
  ['framer-motion/client', motionClientModule],
  ['motion/react-m', motionMiniModule],
  ['framer-motion/m', motionMiniModule],
  ['gsap', { ...GSAP, __esModule: true }],
  ['lucide-react', lucideModule],
  ['clsx', { default: clsx, clsx, __esModule: true }],
  ['classnames', { default: clsx, classNames: clsx, __esModule: true }],
  ['tailwind-merge', { twMerge: clsx, twJoin: clsx, __esModule: true }],
  ['class-variance-authority', { cva, cx: clsx, __esModule: true }],
  ['next-themes', { useTheme, ThemeProvider, __esModule: true }],
  ['next/link', { default: NextLink, Link: NextLink, __esModule: true }],
  ['next/image', { default: NextImage, Image: NextImage, __esModule: true }],
  ['@radix-ui/react-slot', { Slot, Slottable, Root: Slot, __esModule: true }],
  ['@/lib/utils', cnUtils],
  ['~/lib/utils', cnUtils],
  ['@/lib/cn', cnUtils],
  ['~/lib/cn', cnUtils],
  ['@/utils/cn', cnUtils],
  ['~/utils/cn', cnUtils],
  ['@/utils', cnUtils],
  ['lib/utils', cnUtils],
  ['../lib/utils', cnUtils],
  ['../../lib/utils', cnUtils],
  ['./utils', cnUtils],
  ['@/lib/use-reduced-motion', reducedMotionUtils],
  ['~/lib/use-reduced-motion', reducedMotionUtils],
  ['@/hooks/use-reduced-motion', reducedMotionUtils],
  ['~/hooks/use-reduced-motion', reducedMotionUtils],
  ...uiPrimitiveModules.flatMap(([name, mod]): [string, object][] => [
    [`@/components/ui/${name}`, mod],
    [`~/components/ui/${name}`, mod],
  ]),
])
const lookup = modules.get.bind(modules)

export class MotionCodeError extends Error {
  constructor(readonly code: SandboxErrorCode, message: string) {
    super(message)
    this.name = 'MotionCodeError'
  }
}

export class DisallowedImportError extends MotionCodeError {
  constructor(specifier: string) {
    super('DISALLOWED_IMPORT', `Unsupported import: ${specifier.slice(0, 160)}`)
    this.name = 'DisallowedImportError'
  }
}

function requireAllowed(specifier: unknown) {
  if (typeof specifier !== 'string') throw new DisallowedImportError('expected a module name')
  const library = lookup(specifier)
  if (!library) throw new DisallowedImportError(specifier)
  return library
}

// Check original tokens, including type-only and unused imports that the
// transform would erase. Comments, JSX text and strings are not module loads.
function checkImports(code: string) {
  const { tokens } = parse(code, true, true, false)
  const text = (i: number) => code.slice(tokens[i]?.start, tokens[i]?.end)
  for (const [i, token] of tokens.entries()) {
    const prev = tokens[i - 1]?.type
    const next = tokens[i + 1]?.type
    if (token.type === TokenType._import && next === TokenType.parenL) {
      throw new DisallowedImportError('dynamic import()')
    }
    if (token.type === TokenType.name && text(i) === 'require') {
      const isMemberAccess = prev === TokenType.dot || prev === TokenType.questionDot
      const isPropertyKey = !isMemberAccess
        && (next === TokenType.colon || (next === TokenType.question && tokens[i + 2]?.type === TokenType.colon))
      if (isMemberAccess || isPropertyKey) continue
      if (next !== TokenType.parenL || tokens[i + 2]?.type !== TokenType.string
        || tokens[i + 3]?.type !== TokenType.parenR) {
        throw new DisallowedImportError('expected require("module")')
      }
      requireAllowed(text(i + 2).slice(1, -1))
    }
    if (next === TokenType.string && (token.type === TokenType._import
      || (token.type === TokenType.name && text(i) === 'from'))) {
      requireAllowed(text(i + 1).slice(1, -1))
    }
  }
}

function isComponent(value: unknown): value is React.ComponentType {
  if (typeof value === 'function') return true
  return typeof value === 'object' && value !== null && '$$typeof' in value
    && (value.$$typeof === Symbol.for('react.memo') || value.$$typeof === Symbol.for('react.forward_ref'))
}

function resolveComponent(exports: unknown) {
  if (isComponent(exports)) return exports
  if (typeof exports === 'object' && exports !== null) {
    const named = exports as Record<string, unknown>
    for (const key of ['default', 'Demo', 'App', 'Preview', 'MotionDemo']) {
      if (Object.hasOwn(named, key) && isComponent(named[key])) return named[key]
    }
    const candidates = Object.entries(named).filter(([key, value]) => key !== '__esModule' && isComponent(value))
    const demo = candidates.find(([key]) => /^[A-Z].*(?:Demo|Preview|Example)$/.test(key))
    if (demo) return demo[1] as React.ComponentType
    const pascal = candidates.find(([key]) => /^[A-Z]/.test(key))
    if (pascal) return pascal[1] as React.ComponentType
    if (candidates[0]) return candidates[0][1] as React.ComponentType
  }
  throw new MotionCodeError('NO_COMPONENT', 'Export a React component to preview this motion.')
}

// Only for the opaque-origin runner. Neither the compiler nor require is a
// JavaScript security boundary. Never evaluate a snippet in the host realm.
export function compileAndEvaluateMotionCode(code: string): React.ComponentType {
  if (new TextEncoder().encode(code).byteLength > 512 * 1024) {
    throw new MotionCodeError('CODE_TOO_LARGE', 'Motion code exceeds 512 KiB.')
  }
  if (!code.trim()) throw new MotionCodeError('COMPILE_ERROR', 'Motion code is empty.')

  let evaluate: Function
  try {
    checkImports(code)
    const compiled = transform(code, {
      transforms: ['typescript', 'jsx', 'imports'],
      production: true,
    })
    evaluate = new Function('require', 'exports', 'module', 'React', `"use strict";\n{\n${compiled.code}\n}`)
  } catch (error) {
    if (error instanceof DisallowedImportError) throw error
    throw new MotionCodeError('COMPILE_ERROR', error instanceof Error ? error.message : 'Invalid TSX.')
  }

  const module = { exports: {} }
  try {
    evaluate(requireAllowed, module.exports, module, React)
    return resolveComponent(module.exports)
  } catch (error) {
    if (error instanceof MotionCodeError) throw error
    throw new MotionCodeError('RUNTIME_ERROR', error instanceof Error ? error.message : 'Module failed.')
  }
}
