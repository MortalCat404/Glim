import type { ComponentProps } from 'react'

type BadgeProps = ComponentProps<'span'> & { tone?: 'active' | 'expired' | 'revoked' | 'SUCCESS' | 'FAILED' | 'DENIED' }

export function Badge({ tone, className = '', ...props }: BadgeProps) {
  return <span {...props} className={`status-badge ${className}`.trim()} data-tone={tone} />
}

type ChipProps = Omit<ComponentProps<'button'>, 'aria-pressed' | 'type'> & { selected: boolean }

export function ChoiceChip({ selected, className = '', ...props }: ChipProps) {
  return <button {...props} type="button" className={`choice-chip ${className}`.trim()} aria-pressed={selected} />
}

export function FilterChip({ selected, className = '', ...props }: ChipProps) {
  return <button {...props} type="button" className={`filter-chip ${className}`.trim()} aria-pressed={selected} />
}
