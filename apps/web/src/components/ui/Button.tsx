import { Button as BaseButton } from '@base-ui/react/button'

export interface ButtonProps extends Omit<BaseButton.Props, 'className'> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'form' | 'icon'
  className?: string
}

export function Button({ variant = 'secondary', size = 'md', className = '', ...props }: ButtonProps) {
  return <BaseButton type="button" className={`btn ${variant} ${size} ${className}`} {...props} />
}
