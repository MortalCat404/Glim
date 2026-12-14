import type { UserDto } from '@glim/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'
import {
  createContext, lazy, Suspense, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Button } from '../components/ui/Button.js'
import { Dialog } from '../components/ui/Dialog.js'
import { ReferenceBasketDrawer, useBasket } from '../features/basket/index.js'
import { CaptureWorkbench } from '../features/capture/index.js'
import { isEditing, readTransfer } from '../features/capture/shortcuts.js'
import { AssetDetailDrawer } from '../features/detail/index.js'
import { useMotionCopy } from '../features/motion-studio/copy.js'
import { CommandSearchPalette, useDomainEventsInvalidation } from '../features/search/index.js'
import { useLocale } from '../i18n/locale.js'
import { playbackCoordinator } from '../lib/playback/coordinator.js'
import { Sidebar } from './Sidebar.js'
import { Topbar, type Panel } from './Topbar.js'
import '../features/motion-studio/studio.css'

const MotionStudioWorkbench = lazy(async () => ({
  default: (await import('../features/motion-studio/index.js')).MotionStudioWorkbench,
}))

type CaptureTab = 'media' | 'motion'
interface ShellActions {
  user: UserDto
  openCapture: (tab?: CaptureTab) => void
  openSearch: () => void
  openBasket: () => void
  openAssetDetail: (assetId: string) => void
  onSelectTechnique: (id: string) => void
  onSearch: (term: string) => void
}
export const AppShellContext = createContext<ShellActions | null>(null)
export function useAppShell() {
  const value = useContext(AppShellContext)
  if (!value) throw new Error('Workspace pages require AppShell')
  return value
}

const mobileQuery = '(max-width: 680px)'
const railQuery = '(max-width: 1080px)'
function viewport() {
  if (window.matchMedia(mobileQuery).matches) return 'mobile'
  return window.matchMedia(railQuery).matches ? 'rail' : 'full'
}
function onResize(update: () => void) {
  const lists = [mobileQuery, railQuery].map(query => window.matchMedia(query))
  for (const list of lists) list.addEventListener('change', update)
  return () => { for (const list of lists) list.removeEventListener('change', update) }
}

// The current basket has no per-item action slot. Attach accessible buttons
// to the portaled rows, matching by asset code rather than by list position.
function BasketActions({ onOpenAsset }: { onOpenAsset: (id: string) => void }) {
  const { items } = useBasket()
  const { open } = useMotionCopy()
  const [rows, setRows] = useState(new Map<string, Element>())
  useLayoutEffect(() => {
    if (!items.length) return
    function attach() {
      const targets = new Map<string, Element>()
      for (const row of document.querySelectorAll('.ref-panel .ref-list > .ref-row')) {
        const code = row.querySelector('summary strong')?.textContent
        if (code) targets.set(code, row)
      }
      if (!targets.size) return false
      setRows(targets)
      return true
    }
    if (attach()) return
    const observer = new MutationObserver(() => { if (attach()) observer.disconnect() })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [items])
  return items.map(item => {
    const row = rows.get(item.code)
    return row && createPortal(<Button size="icon" variant="ghost" aria-label={open + ' ' + item.code}
      onClick={() => onOpenAsset(item.assetId)}><ArrowUpRight /></Button>, row, item.assetId)
  })
}

export function AppShell({ user, children }: { user: UserDto; children: ReactNode }) {
  const { t } = useLocale()
  const copy = useMotionCopy()
  const navigate = useNavigate()
  const client = useQueryClient()
  useDomainEventsInvalidation()
  const screen = useSyncExternalStore(onResize, viewport, () => 'full' as const)
  const [collapsed, setCollapsed] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [detailAssetId, setDetailAssetId] = useState<string>()
  const [captureTab, setTab] = useState<CaptureTab>('media')
  const [pasted, setPasted] = useState<File | string | null>(null)
  const mode = screen === 'full' && collapsed ? 'rail' : screen
  const close = () => { setPanel(null); setPasted(null) }
  useEffect(() => { setPanel(current => current === 'drawer' ? null : current) }, [screen])

  function toggle() {
    if (screen === 'full') setCollapsed(value => !value)
    else setPanel(current => current === 'drawer' ? null : 'drawer')
  }

  function openCapture(tab: CaptureTab = 'media', source: File | string | null = null) {
    setPasted(source)
    setTab(tab)
    setPanel('capture')
  }
  function openAssetDetail(id: string) {
    close()
    setDetailAssetId(id)
  }
  function saved() {
    close()
    void client.invalidateQueries({ predicate: q => ['discover', 'search', 'inbox'].includes(String(q.queryKey[0])) })
  }
  const shell: ShellActions = {
    user, openCapture, openAssetDetail,
    openSearch: () => setPanel('search'),
    openBasket: () => setPanel('basket'),
    onSelectTechnique: technique => void navigate({ to: '/library', search: { technique } }),
    onSearch: q => void navigate({ to: '/library', search: q ? { q } : {} }),
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return
      if (isEditing(document.activeElement) || event.composedPath().some(isEditing)) return
      if (panel !== 'drawer' && (panel || playbackCoordinator.getSnapshot().detailOwnerId)) return
      const key = event.key.toLowerCase()
      if (event.metaKey || event.ctrlKey) {
        // The palette also handles Cmd+K in the capture phase. Leave Cmd+V
        // native so the subsequent paste carries the actual file or URL.
        if (panel || key !== 'k') return
        setPanel('search')
      } else if (key === '[') toggle()
      else if (key === 'b' && !panel) setPanel('basket')
      else return
      event.preventDefault()
    }
    function paste(event: ClipboardEvent) {
      if (panel || playbackCoordinator.getSnapshot().detailOwnerId || event.defaultPrevented
        || isEditing(event.target) || isEditing(document.activeElement)) return
      const source = readTransfer(event.clipboardData)
      if (!source) return
      event.preventDefault()
      openCapture('media', source)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', paste)
    }
  }, [screen, panel])

  return (
    <AppShellContext.Provider value={shell}>
      <div className="app-shell" data-mode={mode}>
        {mode !== 'mobile' && <Sidebar role={user.role} mode={mode} onToggle={toggle} onNavigate={close} />}
        <div className="workspace">
          <Topbar user={user} mobile={mode === 'mobile'}
            open={next => next === 'capture' ? openCapture() : setPanel(next)} />
          <main>{children}</main>
        </div>
        <Dialog open={panel === 'drawer'} title={t('navigation')} drawer onClose={close}>
          <Sidebar role={user.role} mode="drawer" onToggle={close} onNavigate={close} />
        </Dialog>
        <CommandSearchPalette open={panel === 'search'} onOpenChange={open => setPanel(open ? 'search' : null)}
          onSelectAsset={openAssetDetail} onSelectTechnique={shell.onSelectTechnique} onSearch={shell.onSearch} />
        <Dialog open={panel === 'capture'} title={t('capture')} onClose={close}>
          <div className="ms-tabs" role="group" aria-label={t('capture')}>
            <button type="button" aria-pressed={captureTab === 'media'} onClick={() => setTab('media')}>{copy.media}</button>
            <button type="button" aria-pressed={captureTab === 'motion'} onClick={() => setTab('motion')}>{t('ui_motion')}</button>
          </div>
          {panel === 'capture' && (captureTab === 'media'
            ? <CaptureWorkbench initialSource={pasted} onSaved={saved} />
            : <Suspense fallback={<p role="status">{t('ui_motion')}…</p>}><MotionStudioWorkbench onSaved={saved} /></Suspense>)}
        </Dialog>
        <ReferenceBasketDrawer userId={user.id} open={panel === 'basket'} shortcut={false}
          onOpenChange={open => setPanel(open ? 'basket' : null)} />
        {panel === 'basket' && <BasketActions onOpenAsset={openAssetDetail} />}
        {detailAssetId && <AssetDetailDrawer assetId={detailAssetId} onClose={() => setDetailAssetId(undefined)} />}
      </div>
    </AppShellContext.Provider>
  )
}
