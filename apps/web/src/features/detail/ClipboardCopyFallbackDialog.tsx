import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { LocaleProvider } from '../../i18n/locale.js'
import { useCopy } from './copy.js'
import { ReferencePanel, useFeedback } from './reference-ui.js'

export function ClipboardCopyFallbackDialog({ text, onClose, onCopied }: {
  text: string; onClose: () => void; onCopied?: () => void
}) {
  const { t } = useCopy()
  const field = useRef<HTMLTextAreaElement>(null)
  return <ReferencePanel variant="wide" title={t('manual')} onClose={onClose} initialFocus={field}>
    <p>{t('select')}</p>
    <textarea ref={field} aria-label={t('manual')} className="ref-textarea" value={text} readOnly rows={10}
      onFocus={event => event.currentTarget.select()}
      onCopy={event => {
        const el = event.currentTarget
        if (el.selectionStart === 0 && el.selectionEnd === el.value.length) {
          queueMicrotask(() => { onCopied?.(); onClose() })
        }
      }} />
  </ReferencePanel>
}

function standaloneFallback(text: string) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  root.render(<LocaleProvider><ClipboardCopyFallbackDialog text={text}
    onClose={() => { root.unmount(); host.remove() }} /></LocaleProvider>)
}

export async function copyTextWithFallback(text: string, show = standaloneFallback): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* A denied clipboard still allows manual selection. */ }
  show(text)
  return false
}

// Render nested fallbacks inside the invoking React tree to preserve dialog focus and locale.
export function useCopyAction() {
  const { t } = useCopy()
  const { feedback, notify } = useFeedback()
  const [manual, setManual] = useState<{ text: string; done: () => void }>()
  async function copyText(text: string, message: string, onCopied?: () => Promise<void>) {
    function done() {
      notify(message)
      void onCopied?.().catch(() => notify(t('citeFailed')))
    }
    if (await copyTextWithFallback(text, text => setManual({ text, done }))) done()
  }
  return {
    copyText, notify,
    feedback: <>{feedback}{manual && <ClipboardCopyFallbackDialog text={manual.text}
      onCopied={manual.done} onClose={() => setManual(undefined)} />}</>,
  }
}
