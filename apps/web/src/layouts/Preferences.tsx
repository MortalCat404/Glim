import type { Locale } from '@glim/contracts'
import { Globe, Moon, Sun } from 'lucide-react'
import { useRef, type KeyboardEvent } from 'react'
import { Button } from '../components/ui/Button.js'
import { MenuItem } from '../components/ui/Menu.js'
import { pushToast } from '../components/ui/Toast.js'
import { Tooltip } from '../components/ui/Tooltip.js'
import { useLocale } from '../i18n/locale.js'
import { useTheme } from '../styles/theme.js'

export function LocaleSwitch() {
  const { locale, setLocale, t } = useLocale()
  const zhRef = useRef<HTMLButtonElement | null>(null)
  const enRef = useRef<HTMLButtonElement | null>(null)

  function select(next: Locale) {
    if (locale === next) return
    setLocale(next)
    pushToast({ title: next === 'en' ? 'Switched to English' : '已切换为简体中文' }, 'locale-switch')
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    event.stopPropagation()
    const next: Locale = locale === 'zh-CN' ? 'en' : 'zh-CN'
    select(next)
    ;(next === 'en' ? enRef.current : zhRef.current)?.focus()
  }

  return (
    <div className="locale-switch" role="radiogroup" aria-label={t('language')} data-locale={locale}
      onKeyDown={handleKeyDown}>
      <span className="locale-thumb" aria-hidden="true" />
      <button ref={zhRef} type="button" role="radio" lang="zh-CN" aria-label="中文"
        aria-checked={locale === 'zh-CN'} onClick={() => select('zh-CN')}>中文</button>
      <button ref={enRef} type="button" role="radio" lang="en" aria-label="English"
        aria-checked={locale === 'en'} onClick={() => select('en')}>EN</button>
    </div>
  )
}

export function ThemeToggleButton() {
  const { theme, toggleTheme } = useTheme()
  const { t } = useLocale()
  const dark = theme === 'dark'
  const label = t(dark ? 'light_mode' : 'dark_mode')
  return (
    <Tooltip label={label}>
      <Button variant="ghost" size="icon" aria-label={label} data-theme-toggle="button"
        onClick={toggleTheme}>
        {dark ? <Sun /> : <Moon />}
      </Button>
    </Tooltip>
  )
}

export function Preferences({ menu = false }: { menu?: boolean } = {}) {
  const { theme, toggleTheme } = useTheme()
  const { locale, t } = useLocale()
  const dark = theme === 'dark'
  const label = t(dark ? 'light_mode' : 'dark_mode')
  if (menu) return <>
    <div className="menu-row">
      <Globe aria-hidden="true" />
      <span className="menu-row-label">{locale === 'en' ? 'Language' : '语言'}</span>
      <LocaleSwitch />
    </div>
    <MenuItem data-theme-toggle="menu-item" onClick={toggleTheme}>
      {dark ? <Sun /> : <Moon />}{label}
    </MenuItem>
  </>
  return (
    <>
      <ThemeToggleButton />
      <LocaleSwitch />
    </>
  )
}
