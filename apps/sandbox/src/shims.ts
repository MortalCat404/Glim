import * as React from 'react'
import * as MotionReact from 'motion/react'
import * as Lucide from './icons.js'

export type ClassValue = string | number | boolean | null | undefined | ClassValue[] | Record<string, unknown>

export function clsx(...inputs: ClassValue[]): string {
  const out: string[] = []
  const visit = (value: ClassValue) => {
    if (!value) return
    if (typeof value === 'string' || typeof value === 'number') {
      const text = String(value).trim()
      if (text) out.push(text)
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item)
    } else if (typeof value === 'object') {
      for (const key of Object.keys(value)) {
        if (Object.hasOwn(value, key) && value[key]) out.push(key)
      }
    }
  }
  for (const input of inputs) visit(input)
  return out.join(' ')
}

type VariantMap = Record<string, Record<string, ClassValue>>
type CompoundVariant = Record<string, unknown> & { class?: ClassValue; className?: ClassValue }
interface CvaConfig {
  variants?: VariantMap
  defaultVariants?: Record<string, unknown>
  compoundVariants?: CompoundVariant[]
}

export function cva(base?: ClassValue, config?: CvaConfig) {
  return (props?: Record<string, unknown> & { class?: ClassValue; className?: ClassValue }): string => {
    const out: ClassValue[] = [base]
    const variants = config?.variants
    const defaults = config?.defaultVariants
    const resolved: Record<string, unknown> = {}

    if (variants) {
      for (const key of Object.keys(variants)) {
        const provided = props && Object.hasOwn(props, key) ? props[key] : undefined
        const value = provided === undefined ? defaults?.[key] : provided
        resolved[key] = value
        if (value !== null && value !== undefined) {
          const table = variants[key]
          const matched = table?.[String(value)]
          if (matched) out.push(matched)
        }
      }
    }

    if (config?.compoundVariants) {
      for (const compound of config.compoundVariants) {
        const { class: cvClass, className: cvClassName, ...criteria } = compound
        const matches = Object.keys(criteria).every(key => {
          const expected = criteria[key]
          const actual = resolved[key]
          return Array.isArray(expected) ? expected.includes(actual) : actual === expected
        })
        if (matches) out.push(cvClass, cvClassName)
      }
    }

    if (props?.class) out.push(props.class)
    if (props?.className) out.push(props.className)
    return clsx(out)
  }
}

function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue
      if (typeof ref === 'function') ref(node)
      else (ref as React.MutableRefObject<T | null>).current = node
    }
  }
}

export const Slot = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement> & { children?: React.ReactNode }>(
  function Slot({ children, className, style, ...slotProps }, forwardedRef) {
    if (!React.isValidElement(children)) return null
    const child = children as React.ReactElement<Record<string, unknown>>
    const childProps = child.props ?? {}
    const merged: Record<string, unknown> = { ...slotProps, ...childProps }
    for (const key of Object.keys(slotProps)) {
      const slotVal = (slotProps as Record<string, unknown>)[key]
      const childVal = childProps[key]
      if (/^on[A-Z]/.test(key) && typeof slotVal === 'function' && typeof childVal === 'function') {
        merged[key] = (...args: unknown[]) => {
          (childVal as (...a: unknown[]) => unknown)(...args)
          ;(slotVal as (...a: unknown[]) => unknown)(...args)
        }
      }
    }
    merged.className = clsx(className, childProps.className as ClassValue)
    if (style || childProps.style) {
      merged.style = { ...(style ?? {}), ...((childProps.style as React.CSSProperties | undefined) ?? {}) }
    }
    const childRef = (child as unknown as { ref?: React.Ref<HTMLElement> }).ref
    if (forwardedRef || childRef) merged.ref = mergeRefs(forwardedRef, childRef)
    return React.cloneElement(child, merged)
  },
)

export function Slottable({ children }: { children?: React.ReactNode }) {
  return React.createElement(React.Fragment, null, children)
}

function readDocumentTheme(): 'dark' | 'light' {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

export function useTheme() {
  const [theme, setLocalTheme] = React.useState<'dark' | 'light'>(readDocumentTheme)
  React.useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const sync = () => setLocalTheme(readDocumentTheme())
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  const setTheme = React.useCallback((next: string) => {
    const resolved = next === 'light' ? 'light' : 'dark'
    if (typeof document !== 'undefined') document.documentElement.dataset.theme = resolved
    setLocalTheme(resolved)
  }, [])
  return { theme, resolvedTheme: theme, systemTheme: theme, themes: ['light', 'dark'], setTheme }
}

export function ThemeProvider({ children }: { children?: React.ReactNode }) {
  return React.createElement(React.Fragment, null, children)
}

export const NextLink = React.forwardRef<HTMLAnchorElement, Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href?: string | { pathname?: string } }>(
  function NextLink({ href = '#', onClick, children, ...props }, ref) {
    const url = typeof href === 'string' ? href : href?.pathname ?? '#'
    return React.createElement('a', {
      ref,
      href: url,
      ...props,
      onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event)
        if (!event.defaultPrevented) event.preventDefault()
      },
    }, children)
  },
)

export const NextImage = React.forwardRef<HTMLImageElement, Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src?: string | { src?: string }
  fill?: boolean
  priority?: boolean
  quality?: number
  placeholder?: string
  blurDataURL?: string
  unoptimized?: boolean
  loader?: unknown
}>(function NextImage({
  src, fill, priority: _p, quality: _q, placeholder: _ph, blurDataURL: _b, unoptimized: _u, loader: _l, style, ...props
}, ref) {
  const url = typeof src === 'string' ? src : src?.src ?? ''
  const nextStyle = fill
    ? { position: 'absolute' as const, inset: 0, width: '100%', height: '100%', ...style }
    : style
  return React.createElement('img', { ref, src: url, style: nextStyle, ...props })
})

const fallbackIcons = new Map<string, React.ComponentType<React.SVGProps<SVGSVGElement> & { size?: number | string }>>()
function fallbackLucideIcon(name: string) {
  let Icon = fallbackIcons.get(name)
  if (!Icon) {
    Icon = React.forwardRef<SVGSVGElement, React.SVGProps<SVGSVGElement> & { size?: number | string }>(
      function FallbackLucideIcon({ size = 24, color = 'currentColor', strokeWidth = 2, className, ...props }, ref) {
        return React.createElement(
          'svg',
          {
            ref,
            xmlns: 'http://www.w3.org/2000/svg',
            width: size,
            height: size,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: color,
            strokeWidth,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': props['aria-label'] ? undefined : true,
            'data-lucide-fallback': name,
            className,
            ...props,
          },
          React.createElement('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }),
          React.createElement('circle', { cx: 12, cy: 12, r: 2.5 }),
        )
      },
    )
    Icon.displayName = name
    fallbackIcons.set(name, Icon)
  }
  return Icon
}

// Keep Rollup tree-shaking bound to icons.ts (<=150 icons) while preventing
// pasted community components from crashing on unlisted Lucide icon names.
const curatedIcons: Record<string, unknown> = { ...Lucide }
export const lucideModule = new Proxy(curatedIcons, {
  get(target, prop) {
    if (prop === '__esModule') return true
    if (prop === 'default') return target
    if (Object.hasOwn(target, prop)) return target[prop as string]
    if (typeof prop === 'string' && /^[A-Z][A-Za-z0-9]*$/.test(prop)) {
      return fallbackLucideIcon(prop)
    }
    return undefined
  },
})

const motionExports: Record<string, unknown> = { ...MotionReact }
function createMotionSubpathProxy(factory: object) {
  return new Proxy(motionExports, {
    get(target, prop) {
      if (prop === '__esModule') return true
      if (prop === 'default') return factory
      if (Object.hasOwn(target, prop)) return target[prop as string]
      if (typeof prop === 'string' && /^[a-z][a-zA-Z0-9]*$/.test(prop)) {
        return (factory as Record<string, unknown>)[prop]
      }
      return undefined
    },
  })
}

export const motionClientModule = createMotionSubpathProxy(MotionReact.motion)
export const motionMiniModule = createMotionSubpathProxy(MotionReact.m)

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow hover:opacity-90',
        destructive: 'bg-destructive text-destructive-foreground shadow-sm hover:opacity-90',
        outline: 'border border-border bg-background hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground shadow-sm hover:opacity-80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-md px-8',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

const Button = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: string
  size?: string
  asChild?: boolean
}>(function Button({ className, variant, size, asChild = false, type = 'button', ...props }, ref) {
  const Comp = (asChild ? Slot : 'button') as React.ElementType
  return React.createElement(Comp, {
    ref,
    ...(asChild ? {} : { type }),
    className: buttonVariants({ variant, size, className }),
    ...props,
  })
})

const badgeVariants = cva(
  'inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground shadow',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        destructive: 'border-transparent bg-destructive text-destructive-foreground shadow',
        outline: 'border-border text-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLDivElement> & { variant?: string }) {
  return React.createElement('div', { className: badgeVariants({ variant, className }), ...props })
}

const makeDiv = (base: string, displayName: string) => {
  const Comp = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
    function CardPart({ className, ...props }, ref) {
      return React.createElement('div', { ref, className: clsx(base, className), ...props })
    },
  )
  Comp.displayName = displayName
  return Comp
}

const Card = makeDiv('rounded-xl border border-border bg-card text-card-foreground shadow-sm', 'Card')
const CardHeader = makeDiv('flex flex-col space-y-1.5 p-6', 'CardHeader')
const CardTitle = makeDiv('font-semibold leading-none tracking-tight', 'CardTitle')
const CardDescription = makeDiv('text-sm text-muted-foreground', 'CardDescription')
const CardContent = makeDiv('p-6 pt-0', 'CardContent')
const CardFooter = makeDiv('flex items-center p-6 pt-0', 'CardFooter')
const CardAction = makeDiv('col-start-2 row-span-2 row-start-1 self-start justify-self-end', 'CardAction')

const Separator = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & { orientation?: 'horizontal' | 'vertical'; decorative?: boolean }>(
  function Separator({ className, orientation = 'horizontal', decorative = true, ...props }, ref) {
    return React.createElement('div', {
      ref,
      role: decorative ? 'none' : 'separator',
      'aria-orientation': decorative ? undefined : orientation,
      className: clsx('shrink-0 bg-border', orientation === 'horizontal' ? 'h-[1px] w-full' : 'h-full w-[1px]', className),
      ...props,
    })
  },
)

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, type = 'text', ...props }, ref) {
    return React.createElement('input', {
      ref,
      type,
      className: clsx('flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50', className),
      ...props,
    })
  },
)

const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  function Label({ className, ...props }, ref) {
    return React.createElement('label', {
      ref,
      className: clsx('text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70', className),
      ...props,
    })
  },
)

const Switch = React.forwardRef<HTMLButtonElement, Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> & {
  checked?: boolean
  defaultChecked?: boolean
  onCheckedChange?: (checked: boolean) => void
}>(function Switch({ className, checked, defaultChecked = false, onCheckedChange, onClick, disabled, ...props }, ref) {
  const [inner, setInner] = React.useState(defaultChecked)
  const isOn = checked !== undefined ? checked : inner
  return React.createElement(
    'button',
    {
      ref,
      type: 'button',
      role: 'switch',
      'aria-checked': isOn,
      'data-state': isOn ? 'checked' : 'unchecked',
      disabled,
      className: clsx(
        'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        isOn ? 'bg-primary' : 'bg-input',
        className,
      ),
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event)
        if (event.defaultPrevented || disabled) return
        const next = !isOn
        if (checked === undefined) setInner(next)
        onCheckedChange?.(next)
      },
      ...props,
    },
    React.createElement('span', {
      className: clsx(
        'pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform',
        isOn ? 'translate-x-4' : 'translate-x-0',
      ),
    }),
  )
})

const Slider = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange'> & {
  value?: number[]
  defaultValue?: number[]
  onValueChange?: (value: number[]) => void
}>(function Slider({ className, value, defaultValue = [50], min = 0, max = 100, step = 1, onValueChange, ...props }, ref) {
  const [inner, setInner] = React.useState(defaultValue[0] ?? 50)
  const current = value?.[0] ?? inner
  return React.createElement('input', {
    ref,
    type: 'range',
    min,
    max,
    step,
    value: current,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const next = Number(event.target.value)
      if (value === undefined) setInner(next)
      onValueChange?.([next])
    },
    className: clsx('w-full cursor-pointer accent-primary', className),
    ...props,
  })
})

export const uiPrimitiveModules: ReadonlyArray<[string, object]> = [
  ['button', { Button, buttonVariants, default: Button, __esModule: true }],
  ['badge', { Badge, badgeVariants, default: Badge, __esModule: true }],
  ['card', { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter, CardAction, default: Card, __esModule: true }],
  ['separator', { Separator, default: Separator, __esModule: true }],
  ['input', { Input, default: Input, __esModule: true }],
  ['label', { Label, default: Label, __esModule: true }],
  ['switch', { Switch, default: Switch, __esModule: true }],
  ['slider', { Slider, default: Slider, __esModule: true }],
]
