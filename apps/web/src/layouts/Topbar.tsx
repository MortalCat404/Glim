import type { UserDto } from '@glim/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  Eye, Keyboard, LogOut, PanelLeft, Plus, Search, ShoppingBasket,
} from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react'
import { BrandMark } from '../components/ui/BrandMark.js'
import { Button } from '../components/ui/Button.js'
import { Menu, MenuItem } from '../components/ui/Menu.js'
import { useToast } from '../components/ui/Toast.js'
import { Tooltip } from '../components/ui/Tooltip.js'
import { useBasket } from '../features/basket/index.js'
import { useLocale } from '../i18n/locale.js'
import { ApiClientError, authApi } from '../lib/api-client.js'
import { pureGalleryStore } from '../lib/preferences.js'
import { compactQuery, useMediaQuery } from '../lib/useMediaQuery.js'
import { Preferences, ThemeToggleButton } from './Preferences.js'

export type Panel = 'drawer' | 'search' | 'capture' | 'basket' | 'shortcuts'
export const roleMessageKeys = { MEMBER: 'member', CURATOR: 'curator', ADMIN: 'administrator' } as const

export function AccountMenu({ user, trigger, onOpenShortcuts, side = 'bottom', align = 'end' }: {
  user: UserDto
  trigger: ReactElement
  onOpenShortcuts: () => void
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
}) {
  const { t, locale } = useLocale()
  const compact = useMediaQuery(compactQuery)
  const pure = useSyncExternalStore(pureGalleryStore.subscribe, pureGalleryStore.getSnapshot, pureGalleryStore.getServerSnapshot)
  const [pending, setPending] = useState(false)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const notify = useToast()

  async function signOut() {
    setPending(true)
    try {
      await authApi.signOut()
    } catch (error) {
      if (!(error instanceof ApiClientError && error.status === 401)) {
        notify('request_failed')
        setPending(false)
        return
      }
    }
    await navigate({ to: '/login', replace: true })
    queryClient.clear()
  }

  function togglePure() {
    const next = !pure
    pureGalleryStore.set(next)
    notify({
      text: next
        ? compact ? t('pure_view') : (locale === 'en'
          ? 'Gallery View enabled — pure visual stream (press V to exit)'
          : '已开启简约看图：仅展示纯视觉内容，悬停可看标题与快捷操作（按 V 切回）')
        : (locale === 'en' ? 'Switched to Standard View' : '已切换回标准视图'),
    })
  }

  return (
    <Menu trigger={trigger} side={side} align={align}>
      <div className="account-summary">
        <strong className="truncate">{user.name}</strong>
        <span>{t(roleMessageKeys[user.role])}</span>
      </div>
      <MenuItem onClick={togglePure}>
        <Eye />{t(pure ? 'exit_pure_view' : 'pure_view')}{!compact && <kbd>V</kbd>}
      </MenuItem>
      <Preferences menu />
      <MenuItem onClick={onOpenShortcuts}>
        <Keyboard />{t('shortcuts')}<kbd>?</kbd>
      </MenuItem>
      <div className="menu-sep" role="separator" />
      <MenuItem disabled={pending} onClick={signOut}><LogOut />{t('sign_out')}</MenuItem>
    </Menu>
  )
}

export function Topbar({ user, mobile, collapsed, onExpandSidebar, open }: {
  user: UserDto
  mobile: boolean
  collapsed: boolean
  onExpandSidebar: () => void
  open: (panel: Panel) => void
}) {
  const { t } = useLocale()
  const compact = useMediaQuery(compactQuery)
  const { items } = useBasket()
  const [scrolled, setScrolled] = useState(false)
  const [bump, setBump] = useState(false)
  const prevCount = useRef(items.length)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 6)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (items.length > prevCount.current) {
      setBump(true)
      const timer = setTimeout(() => setBump(false), 360)
      prevCount.current = items.length
      return () => clearTimeout(timer)
    }
    prevCount.current = items.length
  }, [items.length])

  const showBrand = mobile || collapsed
  return (
    <header className={scrolled ? 'topbar scrolled' : 'topbar'}>
      {showBrand && <>
        <Button variant="ghost" size="icon" aria-label={t('expand_sidebar')}
          onClick={mobile ? () => open('drawer') : onExpandSidebar}>
          <PanelLeft />
        </Button>
        <BrandMark iconOnly={mobile} />
      </>}
      <button type="button" className="search-box" aria-label={t('search')} aria-keyshortcuts="Meta+k Control+k"
        onClick={() => open('search')}>
        <Search /><span>{t('search_hint')}</span><kbd>⌘K</kbd>
      </button>
      <div className="topbar-actions">
        <Tooltip label={<>{t('capture')} <kbd>⌘V</kbd></>}>
          <Button variant="primary" className="capture" aria-label={t('capture')} onClick={() => open('capture')}
            aria-keyshortcuts="Meta+v Control+v"><Plus /><span>{t('capture')}</span><kbd>⌘V</kbd></Button>
        </Tooltip>
        <Tooltip label={<>{t('basket')} <kbd>B</kbd></>}>
          <Button className="basket" aria-label={t('basket')} onClick={() => open('basket')}
            aria-keyshortcuts="B">
            <ShoppingBasket />
            {items.length > 0 && <span className={bump ? 'basket-badge bump' : 'basket-badge'}>{items.length}</span>}
          </Button>
        </Tooltip>
        {!compact && <ThemeToggleButton />}
        {showBrand && (
          <AccountMenu user={user} onOpenShortcuts={() => open('shortcuts')} trigger={
            <Button size="icon" className="avatar" aria-label={t('account')}>
              {Array.from(user.name)[0]?.toUpperCase()}
            </Button>
          } />
        )}
      </div>
    </header>
  )
}
