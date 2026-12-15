import { Languages, Moon, Sun } from 'lucide-react'
import { Button } from '../components/ui/Button.js'
import { MenuItem } from '../components/ui/Menu.js'
import { Tooltip } from '../components/ui/Tooltip.js'
import { useLocale } from '../i18n/locale.js'
import { useTheme } from '../styles/theme.js'

export function Preferences({ menu = false, compact = false }: { menu?: boolean; compact?: boolean } = {}) {
  const { theme, toggleTheme } = useTheme()
  const { locale, setLocale, t } = useLocale()
  const dark = theme === 'dark'
  const label = t(dark ? 'light_mode' : 'dark_mode')
  if (menu) return <>
    <MenuItem onClick={toggleTheme}>
      {dark ? <Sun /> : <Moon />}{label}
    </MenuItem>
    {compact && <MenuItem onClick={() => setLocale(locale === 'en' ? 'zh-CN' : 'en')}>
      <Languages />{t('language')} · {locale === 'en' ? '简体中文' : 'English'}
    </MenuItem>}
  </>
  return (
    <>
      <Tooltip label={label}>
        <Button variant="ghost" size="icon" aria-label={label}
          onClick={toggleTheme}>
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
