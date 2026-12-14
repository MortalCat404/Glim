import { Toast as BaseToast } from '@base-ui/react/toast'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLocale, type MessageKey } from '../../i18n/locale.js'

export function ToastProvider({ children }: { children: ReactNode }) {
  return <BaseToast.Provider limit={3}>{children}<Toast /></BaseToast.Provider>
}

export function useToast() {
  const manager = BaseToast.useToastManager<{ message: MessageKey }>()
  return (message: MessageKey) => manager.add({ data: { message } })
}

function Toast() {
  const { t } = useLocale()
  const { toasts } = BaseToast.useToastManager<{ message: MessageKey }>()
  return (
    <BaseToast.Portal>
      <BaseToast.Viewport className="toasts" aria-live="polite" aria-label={t('notifications')}>
        {toasts.map(toast => (
          <BaseToast.Root key={toast.id} toast={toast} className="toast">
            <BaseToast.Title>{toast.data && t(toast.data.message)}</BaseToast.Title>
            <BaseToast.Close aria-label={t('close')}><X /></BaseToast.Close>
          </BaseToast.Root>
        ))}
      </BaseToast.Viewport>
    </BaseToast.Portal>
  )
}
