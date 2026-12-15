import { AlertDialog } from '@base-ui/react/alert-dialog'
import { AlertTriangle, Info, ShieldAlert } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useLocale } from '../../i18n/locale.js'
import { playbackCoordinator } from '../../lib/playback/coordinator.js'
import { Button } from './Button.js'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  description: ReactNode
  confirmLabel: string
  cancelLabel?: string
  tone?: 'danger' | 'warning' | 'default'
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'default',
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { locale } = useLocale()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const owner = useId()

  useLayoutEffect(() => {
    if (!open) return
    playbackCoordinator.enterDetailMutex(owner)
    return () => playbackCoordinator.exitDetailMutex(owner)
  }, [owner, open])

  const Icon = tone === 'danger' ? ShieldAlert : tone === 'warning' ? AlertTriangle : Info
  const dismissLabel = cancelLabel ?? (locale === 'en' ? 'Cancel' : '取消')

  return (
    <AlertDialog.Root open={open} onOpenChange={next => { if (!next && !busy) onClose() }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="alert-backdrop" />
        <AlertDialog.Popup className="alert-dialog" initialFocus={cancelRef}>
          <div className="alert-body">
            <span className="alert-icon" data-tone={tone} aria-hidden="true">
              <Icon />
            </span>
            <div className="alert-copy">
              <AlertDialog.Title className="alert-title">{title}</AlertDialog.Title>
              <AlertDialog.Description className="alert-description">{description}</AlertDialog.Description>
            </div>
          </div>
          <div className="alert-actions">
            <AlertDialog.Close
              render={<Button ref={cancelRef} variant="secondary" disabled={busy} />}
            >
              {dismissLabel}
            </AlertDialog.Close>
            <Button
              variant={tone === 'danger' ? 'danger-solid' : 'primary'}
              disabled={busy}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
