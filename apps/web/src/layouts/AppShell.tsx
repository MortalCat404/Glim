import type { UserDto } from '@glim/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Upload } from 'lucide-react'
import {
  createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Dialog } from '../components/ui/Dialog.js'
import { useToast } from '../components/ui/Toast.js'
import { ReferenceBasketDrawer } from '../features/basket/index.js'
import { CaptureWorkbench } from '../features/capture/index.js'
import { isEditing, readTransfer } from '../features/capture/shortcuts.js'
import { AssetDetailDrawer } from '../features/detail/index.js'
import { useMotionCopy } from '../features/motion-studio/copy.js'
import { CommandSearchPalette, useDomainEventsInvalidation } from '../features/search/index.js'
import { useLocale } from '../i18n/locale.js'
import { playbackCoordinator } from '../lib/playback/coordinator.js'
import { pureGalleryStore, readPreference, savePreference } from '../lib/preferences.js'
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

const shortcutRows = {
  'zh-CN': [
    ['⌘K', '全局搜索'],
    ['⌘V', '粘贴图片或链接收录'],
    ['[', '收起 / 展开左侧导航栏'],
    ['V', '切换简约看图（纯视觉浏览） / 标准视图'],
    ['S', '收藏或归入合集（详情页 / 悬停卡片）'],
    ['B', '加入引用篮（详情页 / 悬停卡片）或开关引用篮'],
    ['C', '复制提示词（详情页 / 悬停卡片）'],
    ['← / →', '详情页切换上一条 / 下一条素材'],
    ['I / O', '视频打入点 / 出点（收录剪辑条）'],
    ['J / K', '收件箱切换下一条 / 上一条'],
    ['Esc', '关闭当前浮层'],
    ['?', '打开快捷键说明'],
  ],
  en: [
    ['⌘K', 'Global command search'],
    ['⌘V', 'Paste image or URL to capture'],
    ['[', 'Collapse / expand sidebar'],
    ['V', 'Toggle Gallery View / Standard View'],
    ['S', 'Bookmark or organize into collections (Detail / hovered card)'],
    ['B', 'Add to Reference Basket (Detail / hovered card) or toggle Basket'],
    ['C', 'Copy prompt (Detail / hovered card)'],
    ['← / →', 'Previous / next asset in detail sheet'],
    ['I / O', 'Set In / Out points (Capture trimmer)'],
    ['J / K', 'Next / Previous item in Inbox'],
    ['Esc', 'Close active sheet or overlay'],
    ['?', 'Show keyboard shortcuts'],
  ],
} as const

export function AppShell({ user, children }: { user: UserDto; children: ReactNode }) {
  const { t, locale } = useLocale()
  const copy = useMotionCopy()
  const notify = useToast()
  const navigate = useNavigate()
  const client = useQueryClient()
  useDomainEventsInvalidation()
  const screen = useSyncExternalStore(onResize, viewport, () => 'full' as const)
  const [collapsed, setCollapsed] = useState(() => readPreference('glim.sb.collapsed') === '1')
  const [panel, setPanel] = useState<Panel | null>(null)
  const [detailAssetId, setDetailAssetId] = useState<string>()
  const [captureTab, setTab] = useState<CaptureTab>('media')
  const [motionVisited, setMotionVisited] = useState(false)
  const [pasted, setPasted] = useState<File | string | null>(null)
  const [draggingFiles, setDraggingFiles] = useState(false)
  const dragDepth = useRef(0)
  const mode = screen === 'full' && collapsed ? 'rail' : screen
  const close = useCallback(() => { setPanel(null); setPasted(null); setMotionVisited(false) }, [])
  useEffect(() => { setPanel(current => current === 'drawer' ? null : current) }, [screen])

  function toggle() {
    if (screen === 'full') {
      setCollapsed(value => {
        const next = !value
        savePreference('glim.sb.collapsed', next ? '1' : '0')
        return next
      })
    } else {
      setPanel(current => current === 'drawer' ? null : 'drawer')
    }
  }

  const openCapture = useCallback((tab: CaptureTab = 'media', source: File | string | null = null) => {
    setPasted(source)
    setTab(tab)
    if (tab === 'motion') setMotionVisited(true)
    setPanel('capture')
  }, [])
  const openAssetDetail = useCallback((id: string) => {
    close()
    setDetailAssetId(id)
  }, [close])
  function refreshAssets() {
    void client.invalidateQueries({ predicate: q => ['discover', 'search', 'inbox', 'collections', 'me'].includes(String(q.queryKey[0])) })
  }
  function saved(_asset?: unknown, opts?: { keepOpen?: boolean }) {
    if (!opts?.keepOpen) close()
    refreshAssets()
  }
  const shell = useMemo<ShellActions>(() => ({
    user, openCapture, openAssetDetail,
    openSearch: () => setPanel('search'),
    openBasket: () => setPanel('basket'),
    onSelectTechnique: technique => void navigate({ to: '/library', search: { technique } }),
    onSearch: q => void navigate({ to: '/library', search: q ? { q } : {} }),
  }), [user, openCapture, openAssetDetail, navigate])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.defaultPrevented || event.isComposing || event.altKey) return
      if (isEditing(document.activeElement) || event.composedPath().some(isEditing)) return
      const hasDetail = !!playbackCoordinator.getSnapshot().detailOwnerId
      if (event.key === '?' && !event.metaKey && !event.ctrlKey) {
        if (panel && panel !== 'shortcuts') return
        event.preventDefault()
        setPanel(current => current === 'shortcuts' ? null : 'shortcuts')
        return
      }
      if (event.shiftKey) return
      if (panel !== 'drawer' && (panel || hasDetail)) return
      const key = event.key.toLowerCase()
      if (event.metaKey || event.ctrlKey) {
        // The palette also handles Cmd+K in the capture phase. Leave Cmd+V
        // native so the subsequent paste carries the actual file or URL.
        if (panel || key !== 'k') return
        setPanel('search')
      } else if (key === '[') toggle()
      else if (key === 'b' && !panel) setPanel('basket')
      else if (key === 'v' && !panel) {
        const next = !pureGalleryStore.getSnapshot()
        pureGalleryStore.set(next)
        notify({
          text: next
            ? (locale === 'en'
              ? 'Gallery View enabled — pure visual stream (press V to exit)'
              : '已开启简约看图：仅展示纯视觉内容，悬停可看标题与快捷操作（按 V 切回）')
            : (locale === 'en' ? 'Switched to Standard View' : '已切换回标准视图'),
        })
      } else return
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
    function onDragEnter(event: DragEvent) {
      if (panel === 'capture' || !event.dataTransfer?.types.includes('Files')) return
      dragDepth.current += 1
      setDraggingFiles(true)
    }
    function onDragOver(event: DragEvent) {
      if (panel === 'capture' || !event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
    }
    function onDragLeave() {
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDraggingFiles(false)
    }
    function onDrop(event: DragEvent) {
      if (panel === 'capture') return
      const file = event.dataTransfer?.files?.[0]
      dragDepth.current = 0
      setDraggingFiles(false)
      if (!file) return
      event.preventDefault()
      openCapture('media', file)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', paste)
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', paste)
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [screen, panel, locale, notify])

  return (
    <AppShellContext.Provider value={shell}>
      <div className="app-shell" data-mode={mode}>
        {mode !== 'mobile' && (
          <Sidebar user={user} mode={mode} onToggle={toggle} onNavigate={close}
            onOpenShortcuts={() => setPanel('shortcuts')} />
        )}
        <div className="workspace">
          <Topbar user={user} mobile={mode === 'mobile'}
            open={next => next === 'capture' ? openCapture() : setPanel(next)} />
          <main>{children}</main>
        </div>
        <Dialog open={panel === 'drawer'} title={t('navigation')} drawer onClose={close}>
          <Sidebar user={user} mode="drawer" onToggle={close} onNavigate={close}
            onOpenShortcuts={() => setPanel('shortcuts')} />
        </Dialog>
        <Dialog open={panel === 'shortcuts'} title={t('keyboard_shortcuts')} onClose={close}>
          <table className="shortcuts-table">
            <tbody>
              {shortcutRows[locale].map(([keys, desc]) => (
                <tr key={keys}><td><kbd>{keys}</kbd></td><td>{desc}</td></tr>
              ))}
            </tbody>
          </table>
        </Dialog>
        <CommandSearchPalette open={panel === 'search'} onOpenChange={open => setPanel(open ? 'search' : null)}
          onSelectAsset={openAssetDetail} onSelectTechnique={shell.onSelectTechnique} onSearch={shell.onSearch}
          onCapture={() => openCapture('media')} onOpenBasket={() => setPanel('basket')} />
        <Dialog open={panel === 'capture'} title={t('capture')} className="capture-dialog" onClose={close}>
          <div className="ms-tabs" role="group" aria-label={t('capture')}>
            <button type="button" aria-pressed={captureTab === 'media'} onClick={() => setTab('media')}>{copy.media}</button>
            <button type="button" aria-pressed={captureTab === 'motion'} onClick={() => { setTab('motion'); setMotionVisited(true) }}>{t('ui_motion')}</button>
          </div>
          {panel === 'capture' && (
            <>
              <div className="capture-tab-panel" hidden={captureTab !== 'media'}>
                <CaptureWorkbench initialSource={pasted} userRole={user.role} onSaved={saved} />
              </div>
              {(captureTab === 'motion' || motionVisited) && (
                <div className="capture-tab-panel" hidden={captureTab !== 'motion'}>
                  <Suspense fallback={<p role="status">{t('ui_motion')}…</p>}>
                    <MotionStudioWorkbench userRole={user.role} onSaved={saved} />
                  </Suspense>
                </div>
              )}
            </>
          )}
        </Dialog>
        <ReferenceBasketDrawer userId={user.id} open={panel === 'basket'} shortcut={false}
          onOpenAsset={openAssetDetail}
          onOpenChange={open => setPanel(open ? 'basket' : null)} />
        {detailAssetId && (
          <AssetDetailDrawer assetId={detailAssetId} userId={user.id}
            onArchived={refreshAssets}
            onClose={() => setDetailAssetId(undefined)} />
        )}
        {draggingFiles && (
          <div className="drag-overlay" role="status">
            <div className="drag-pill">
              <span className="drag-ic"><Upload /></span>
              <div>
                <div>{t('drop_to_capture')}</div>
                <small>{t('drop_to_capture_hint')}</small>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShellContext.Provider>
  )
}
