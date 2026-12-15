import { Toast as BaseToast } from '@base-ui/react/toast'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLocale, type MessageKey } from '../../i18n/locale.js'

export interface ToastPayload {
  message?: MessageKey
  text?: string
  action?: { label: string; onClick: () => void }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return <BaseToast.Provider limit={3}>{children}<Toast /></BaseToast.Provider>
}

export function useToast() {
  const manager = BaseToast.useToastManager<ToastPayload>()
  return (input: MessageKey | ToastPayload) => {
    const data: ToastPayload = typeof input === 'string' ? { message: input } : input
    manager.add({ data })
  }
}

function Toast() {
  const { t } = useLocale()
  const manager = BaseToast.useToastManager<ToastPayload>()
  return (
    <BaseToast.Portal>
      <BaseToast.Viewport className="toasts" aria-live="polite" aria-label={t('notifications')}>
        {manager.toasts.map(toast => (
          <BaseToast.Root key={toast.id} toast={toast} className="toast">
            <BaseToast.Title>
              {toast.data?.text ?? (toast.data?.message ? t(toast.data.message) : null)}
            </BaseToast.Title>
            {toast.data?.action && (
              <button type="button" className="toast-action" onClick={() => {
                toast.data?.action?.onClick()
                manager.close(toast.id)
              }}>
                {toast.data.action.label}
              </button>
            )}
            <BaseToast.Close aria-label={t('close')}><X /></BaseToast.Close>
          </BaseToast.Root>
        ))}
      </BaseToast.Viewport>
    </BaseToast.Portal>
  )
}
