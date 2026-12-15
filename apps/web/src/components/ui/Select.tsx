import { ChevronDown } from 'lucide-react'
import type { ComponentProps } from 'react'

type SelectProps = Omit<ComponentProps<'select'>, 'size' | 'multiple'> & {
  size?: 'sm' | 'form'
  indicator?: 'ok' | 'warn' | 'danger'
}

export function Select({ size = 'form', indicator, className = '', ...props }: SelectProps) {
  return (
    <span className={`select-wrap ${size}`}>
      {indicator && <span className="select-dot" aria-hidden="true" style={{ background: `var(--${indicator})` }} />}
      <select className={`input ${className}`.trim()} {...props} />
      <ChevronDown className="select-chevron" aria-hidden="true" />
    </span>
  )
}
