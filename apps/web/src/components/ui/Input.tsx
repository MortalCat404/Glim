import { Input as BaseInput } from '@base-ui/react/input'
import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { useLocale } from '../../i18n/locale.js'
import { Button } from './Button.js'

export function Input({ type = 'text', ...props }: Omit<BaseInput.Props, 'className'>) {
  const { t } = useLocale()
  const [visible, setVisible] = useState(false)
  if (type !== 'password') return <BaseInput {...props} className="input" type={type} />
  return (
    <div className="password-wrap">
      <BaseInput {...props} className="input" type={visible ? 'text' : 'password'} />
      <Button size="icon" variant="ghost" aria-label={t(visible ? 'hide_password' : 'show_password')}
        onClick={() => setVisible(value => !value)}>
        {visible ? <EyeOff /> : <Eye />}
      </Button>
    </div>
  )
}
