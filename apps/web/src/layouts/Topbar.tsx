import type { UserDto } from '@glim/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { LogOut, PanelLeft, Plus, Search, ShoppingBasket } from 'lucide-react'
import { useState } from 'react'
import { BrandMark } from '../components/ui/BrandMark.js'
import { Button } from '../components/ui/Button.js'
import { Menu, MenuItem } from '../components/ui/Menu.js'
import { useToast } from '../components/ui/Toast.js'
import { Tooltip } from '../components/ui/Tooltip.js'
import { useCopy as useSearchCopy } from '../features/search/copy.js'
import { useLocale } from '../i18n/locale.js'
import { ApiClientError, authApi } from '../lib/api-client.js'
import { Preferences } from './Preferences.js'

export type Panel = 'drawer' | 'search' | 'capture' | 'basket'
const roles = { MEMBER: 'member', CURATOR: 'curator', ADMIN: 'administrator' } as const

function UserMenu({ user }: { user: UserDto }) {
  const { t } = useLocale()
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

  return (
    <Menu trigger={
      <Button size="icon" className="avatar" aria-label={t('account')} disabled={pending}>
        {Array.from(user.name)[0]?.toUpperCase()}
      </Button>
    }>
      <div className="account-summary">
        <strong className="truncate">{user.name}</strong>
        <span>{t(roles[user.role])}</span>
      </div>
      <MenuItem onClick={signOut}><LogOut />{t('sign_out')}</MenuItem>
    </Menu>
  )
}

export function Topbar({ user, mobile, open }: {
  user: UserDto
  mobile: boolean
  open: (panel: Panel) => void
}) {
  const { t } = useLocale()
  const { copy } = useSearchCopy()
  return (
    <header className="topbar">
      {mobile && <>
        <Button variant="ghost" size="icon" aria-label={t('expand_sidebar')} onClick={() => open('drawer')}>
          <PanelLeft />
        </Button>
        <BrandMark iconOnly />
      </>}
      <button type="button" className="search-box" aria-label={t('search')} aria-keyshortcuts="Meta+k Control+k"
        onClick={() => open('search')}>
        <Search /><span>{copy.search}</span><kbd>⌘K</kbd>
      </button>
      <div className="topbar-actions">
        <Tooltip label={<>{t('capture')} <kbd>⌘V</kbd></>}>
          <Button variant="primary" className="capture" aria-label={t('capture')} onClick={() => open('capture')}
            aria-keyshortcuts="Meta+v Control+v"><Plus /><span>{t('capture')}</span><kbd>⌘V</kbd></Button>
        </Tooltip>
        <Tooltip label={<>{t('basket')} <kbd>B</kbd></>}>
          <Button className="basket" aria-label={t('basket')} onClick={() => open('basket')}
            aria-keyshortcuts="B"><ShoppingBasket /><kbd>B</kbd></Button>
        </Tooltip>
        <Preferences />
        <UserMenu user={user} />
      </div>
    </header>
  )
}
