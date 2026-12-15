import { Button as BaseButton } from '@base-ui/react/button'
import type { Ref } from 'react'

export interface ButtonProps extends Omit<BaseButton.Props, 'className'> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid'
  size?: 'sm' | 'md' | 'form' | 'icon'
  className?: string
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant = 'secondary', size = 'md', className = '', ...props }: ButtonProps) {
  return <BaseButton type="button" className={`btn ${variant} ${size} ${className}`.trim()} {...props} />
}
