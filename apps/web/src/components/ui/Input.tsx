import { Input as BaseInput } from '@base-ui/react/input'
import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { useLocale } from '../../i18n/locale.js'
import { Button } from './Button.js'

type InputProps = Omit<BaseInput.Props, 'className'> & { className?: string }

export function Input({ type = 'text', className = '', ...props }: InputProps) {
  const classes = `input ${className}`.trim()
  const { t } = useLocale()
  const [visible, setVisible] = useState(false)
  if (type !== 'password') return <BaseInput {...props} className={classes} type={type} />
  return (
    <div className="password-wrap">
      <BaseInput {...props} className={classes} type={visible ? 'text' : 'password'} />
      <Button size="icon" variant="ghost" disabled={props.disabled ?? false} aria-label={t(visible ? 'hide_password' : 'show_password')}
        onClick={() => setVisible(value => !value)}>
        {visible ? <EyeOff /> : <Eye />}
      </Button>
    </div>
  )
}
