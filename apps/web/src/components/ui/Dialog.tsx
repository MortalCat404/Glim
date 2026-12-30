import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useLocale } from '../../i18n/locale.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { Button } from './Button.js'

interface DialogProps {
  title: string
  open: boolean
  onClose: () => void
  children: ReactNode
  drawer?: boolean
  layer?: 'base' | 'elevated'
  className?: string
  initialFocus?: BaseDialog.Popup.Props['initialFocus']
}

export function Dialog({
  title, open, onClose, children, drawer = false, layer = 'base', className, initialFocus,
}: DialogProps) {
  const { t } = useLocale()
  const panel = useRef<HTMLDivElement>(null)
  const owner = useId()
  useLayoutEffect(() => {
    if (!open) return
    playbackCoordinator.enterDetailMutex(owner)
    return () => playbackCoordinator.exitDetailMutex(owner)
  }, [owner, open])

  const popupClass = [drawer ? 'drawer' : 'dialog', className].filter(Boolean).join(' ')
  return (
    <BaseDialog.Root open={open} onOpenChange={next => { if (!next) onClose() }}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="dialog-backdrop" data-layer={layer} />
        <BaseDialog.Popup className={popupClass} data-layer={layer} ref={panel} tabIndex={-1} initialFocus={initialFocus ?? panel}>
          <div className={drawer ? 'sr-only' : 'dialog-header'}>
            <BaseDialog.Title>{title}</BaseDialog.Title>
            {!drawer && <BaseDialog.Close render={<Button size="icon" variant="ghost" className="dialog-close" aria-label={t('close')} />}>
              <X />
            </BaseDialog.Close>}
          </div>
          {drawer ? children : <div className="dialog-body">{children}</div>}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  )
}
