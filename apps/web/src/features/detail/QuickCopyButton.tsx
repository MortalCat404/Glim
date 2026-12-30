import type { CompilePromptRequest, PromptTarget } from '@glim/contracts'
import { useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { flashCopyButton, GlimCopyIcon } from '../../components/ui/GlimCopyIcon.js'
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
  onCopied?: () => void
  onCited?: () => void
}

export function useQuickCopy() {
  const { t, locale } = useCopy()
  const [busy, setBusy] = useState(false)
  const { copyText, notify, feedback } = useCopyAction()
  async function run({ assetId, target = 'GENERAL_CHAT', request, overrideText, onCopied, onCited }: QuickCopyButtonProps) {
    if (busy) return
    setBusy(true)
    const input = request ?? { items: [{ assetId }], purpose: t('defaultPurpose'), locale, target }
    try {
      if (overrideText !== undefined) {
        await copyText(overrideText, t('copied') + t('prompt'), async () => {
          onCopied?.()
          await citeCopies(input, 'WEB_COPY')
          onCited?.()
        })
      } else {
        const result = await compile(input)
        await copyText(result.prompt, t('copied') + result.skeleton.borrow.slice(0, 52), async () => {
          onCopied?.()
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
  const { assetId, disabled, shortcut = true, onCopied } = props
  const { t } = useCopy()
  const { run, busy, feedback } = useQuickCopy()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const trigger = () => void run({
    ...props,
    onCopied: () => {
      flashCopyButton(buttonRef.current, t('copiedPromptShort'))
      onCopied?.()
    },
  })
  useShortcut('c', trigger, shortcut && !disabled, assetId)
  return (
    <>
      <Button
        ref={buttonRef}
        variant="primary"
        className="glim-cp-btn"
        aria-keyshortcuts="C"
        data-glim-key="c"
        data-glim-reference={assetId}
        data-cp-done={t('copiedPromptShort')}
        title={t('quick')}
        disabled={busy || disabled}
        onClick={trigger}
      >
        <GlimCopyIcon />
        <span className="cp-lbl">{t('copy')}</span>
        <kbd>C</kbd>
      </Button>
      {feedback}
    </>
  )
}
