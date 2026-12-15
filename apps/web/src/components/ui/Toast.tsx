import { Toast as BaseToast } from '@base-ui/react/toast'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLocale, type MessageKey } from '../../i18n/locale.js'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastPayload {
  title: string
  description?: string
  action?: ToastAction | undefined
  tone?: 'success' | 'error'
}

// Base UI subscribes only while the provider is mounted. Nothing is queued during SSR.
const manager = BaseToast.createToastManager<ToastPayload>()

export function pushToast(data: ToastPayload, id?: string) {
  manager.add({ id, data, title: data.title, description: data.description, timeout: 4000 })
}

export function dismissToast(id: string) {
  manager.close(id)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return <BaseToast.Provider toastManager={manager} limit={3}>{children}<Toast /></BaseToast.Provider>
}

export function useToast() {
  const { t } = useLocale()
  return (input: MessageKey | { text: string; action?: ToastAction }) => {
    if (typeof input === 'string') pushToast({ title: t(input) })
    else pushToast({ title: input.text, action: input.action })
  }
}

function Toast() {
  const { t } = useLocale()
  const { toasts, close } = BaseToast.useToastManager<ToastPayload>()
  return (
    <BaseToast.Portal>
      <BaseToast.Viewport className="toasts" aria-live="polite" aria-label={t('notifications')}>
        {toasts.map(toast => (
          <BaseToast.Root key={toast.id} toast={toast} className="toast" data-tone={toast.data?.tone}>
            <div>
              <BaseToast.Title />
              <BaseToast.Description className="toast-description" />
            </div>
            {toast.data?.action && (
              <BaseToast.Action className="toast-action" onClick={() => {
                close(toast.id)
                toast.data?.action?.onClick()
              }}>
                {toast.data.action.label}
              </BaseToast.Action>
            )}
            <BaseToast.Close aria-label={t('close')}><X /></BaseToast.Close>
          </BaseToast.Root>
        ))}
      </BaseToast.Viewport>
    </BaseToast.Portal>
  )
}
