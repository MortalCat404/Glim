import { Moon, Sun } from 'lucide-react'
import { Button } from '../components/ui/Button.js'
import { Tooltip } from '../components/ui/Tooltip.js'
import { useLocale } from '../i18n/locale.js'
import { useTheme } from '../styles/theme.js'

export function Preferences() {
  const { theme, toggleTheme } = useTheme()
  const { locale, setLocale, t } = useLocale()
  const dark = theme === 'dark'
  const label = t(dark ? 'light_mode' : 'dark_mode')
  return (
    <>
      <Tooltip label={label}>
        <Button variant="ghost" size="icon" aria-label={label}
          onClick={event => toggleTheme(event.currentTarget)}>
          {dark ? <Sun /> : <Moon />}
        </Button>
      </Tooltip>
      <div className="locale-switch" role="group" aria-label={t('language')}>
        <button type="button" lang="zh-CN" aria-label="中文" aria-pressed={locale === 'zh-CN'}
          onClick={() => setLocale('zh-CN')}>中</button>
        <button type="button" lang="en" aria-label="English" aria-pressed={locale === 'en'}
          onClick={() => setLocale('en')}>EN</button>
      </div>
    </>
  )
}
