import type { CompilePromptRequest, PromptTarget } from '@glim/contracts'
import { Zap } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { ApiClientError } from '../../lib/api-client.js'
import { useCopyAction } from './ClipboardCopyFallbackDialog.js'
import { useCopy } from './copy.js'
import { citeCopies, compile } from './reference-api.js'
import { useShortcut } from './reference-ui.js'

export interface QuickCopyButtonProps {
  assetId: string
  target?: PromptTarget
  request?: CompilePromptRequest | undefined
  overrideText?: string | undefined
  disabled?: boolean
  shortcut?: boolean
  onCited?: () => void
}

export function useQuickCopy() {
  const { t, locale } = useCopy()
  const [busy, setBusy] = useState(false)
  const { copyText, notify, feedback } = useCopyAction()
  async function run({ assetId, target = 'GENERAL_CHAT', request, overrideText, onCited }: QuickCopyButtonProps) {
    if (busy) return
    setBusy(true)
    const input = request ?? { items: [{ assetId }], purpose: t('defaultPurpose'), locale, target }
    try {
      if (overrideText !== undefined) {
        await copyText(overrideText, t('copied') + t('prompt'), async () => {
          await citeCopies(input, 'WEB_COPY')
          onCited?.()
        })
      } else {
        const result = await compile(input)
        await copyText(result.prompt, t('copied') + result.skeleton.borrow.slice(0, 52), async () => {
          await citeCopies(input, 'WEB_COPY')
          onCited?.()
        })
      }
    } catch (error) {
      notify(error instanceof ApiClientError && error.code === 'CONFIDENTIAL_BLOCKED' ? t('blocked') : t('error'))
    } finally { setBusy(false) }
  }
  return { run, busy, feedback }
}

export function QuickCopyButton(props: QuickCopyButtonProps) {
  const { assetId, disabled, shortcut = true } = props
  const { t } = useCopy()
  const { run, busy, feedback } = useQuickCopy()
  useShortcut('c', () => void run(props), shortcut && !disabled, assetId)
  return <><Button variant="primary" aria-keyshortcuts="C" data-glim-key="c" data-glim-reference={assetId}
    title={t('quick')} disabled={busy || disabled} onClick={() => void run(props)}>
    <Zap />{t('copy')} <kbd>C</kbd>
  </Button>{feedback}</>
}
