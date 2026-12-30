import { Camera, ImagePlus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { useLocale } from '../../i18n/locale.js'
import { COVER_IMAGE_MIMES, validateCoverFile } from './api.js'
import { isEditing } from './shortcuts.js'

const copy = {
  'zh-CN': {
    label: '自定义封面（可选）',
    drop: '上传、拖入或 ⌘V 粘贴封面图',
    hint: 'PNG / JPG / WebP / GIF / AVIF，≤ 20 MB',
    choose: '选择图片',
    replace: '更换封面',
    remove: '移除封面',
    capture: '截取当前画面',
    capturing: '截取中…',
    processing: '封面生成中…',
    svg: '不支持 SVG，请改用 PNG、JPG 或 WebP。',
    unsupported: '仅支持 PNG、JPG、WebP、GIF 或 AVIF 图片。',
    tooLarge: '封面图片不能超过 20 MB。',
    invalidInput: '图片文件为空或无效，请重新选择。',
  },
  en: {
    label: 'Custom cover (optional)',
    drop: 'Upload, drop, or press ⌘V to paste a cover',
    hint: 'PNG / JPG / WebP / GIF / AVIF, up to 20 MB',
    choose: 'Choose image',
    replace: 'Replace cover',
    remove: 'Remove cover',
    capture: 'Capture frame',
    capturing: 'Capturing…',
    processing: 'Generating cover…',
    svg: 'SVG is unsupported. Choose PNG, JPG or WebP.',
    unsupported: 'Only PNG, JPG, WebP, GIF or AVIF images are supported.',
    tooLarge: 'Cover image must be 20 MB or smaller.',
    invalidInput: 'Image file is empty or invalid.',
  },
} as const

export interface CoverPickerProps {
  file?: File | null
  existingUrl?: string | null
  onChangeFile: (file: File | null) => void
  onRemoveExisting?: (() => void) | undefined
  onCaptureFrame?: (() => void) | undefined
  capturing?: boolean
  autoHint?: string | undefined
  disabled?: boolean
  processing?: boolean
  enableGlobalPaste?: boolean
  compact?: boolean
  label?: string
}

export function CoverPicker({
  file = null,
  existingUrl = null,
  onChangeFile,
  onRemoveExisting,
  onCaptureFrame,
  capturing = false,
  autoHint,
  disabled = false,
  processing = false,
  enableGlobalPaste = false,
  compact = false,
  label,
}: CoverPickerProps) {
  const { locale } = useLocale()
  const c = copy[locale]
  const inputRef = useRef<HTMLInputElement>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [dragging, setDragging] = useState(false)
  const [err, setErr] = useState<'svg' | 'unsupported' | 'tooLarge' | 'invalidInput'>()

  useEffect(() => {
    if (!file) { setPreviewUrl(''); return }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function accept(next: File | null) {
    if (disabled) return
    if (!next) {
      setErr(undefined)
      onChangeFile(null)
      return
    }
    const issue = validateCoverFile(next)
    if (issue) { setErr(issue); return }
    setErr(undefined)
    onChangeFile(next)
  }

  useEffect(() => {
    if (!enableGlobalPaste || disabled) return
    function onPaste(event: ClipboardEvent) {
      if (event.defaultPrevented) return
      const files = Array.from(event.clipboardData?.files ?? [])
      const imageFile = files.find(f => f.type.startsWith('image/'))
      if (!imageFile) return
      // Allow pasting screenshots even when cursor isn't in an image dropzone,
      // while never intercepting pure text paste inside inputs or CodeMirror.
      if (isEditing(event.target) && event.clipboardData?.getData('text/plain')) return
      event.preventDefault()
      accept(imageFile)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [enableGlobalPaste, disabled, onChangeFile])

  const shownUrl = previewUrl || existingUrl || ''
  const hasCover = Boolean(shownUrl)

  return (
    <div className={compact ? 'cover-picker is-compact' : 'cover-picker'}>
      <div className="cover-picker-head">
        <span>{label ?? c.label}</span>
        <div className="cover-picker-actions">
          {processing && <small className="cover-picker-status" role="status">{c.processing}</small>}
          {onCaptureFrame && (
            <Button size="sm" variant="ghost" disabled={disabled || capturing} onClick={onCaptureFrame}>
              <Camera />{capturing ? c.capturing : c.capture}
            </Button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={COVER_IMAGE_MIMES.join(',')}
        disabled={disabled}
        onChange={e => {
          const picked = e.currentTarget.files?.[0]
          if (picked) accept(picked)
          e.currentTarget.value = ''
        }}
      />
      <div
        className="cover-picker-drop"
        data-active={dragging || undefined}
        data-filled={hasCover || undefined}
        onDragOver={e => { e.preventDefault(); if (!disabled) setDragging(true) }}
        onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
        onDrop={e => {
          e.preventDefault()
          setDragging(false)
          const dropped = e.dataTransfer?.files?.[0]
          if (dropped) accept(dropped)
        }}
        onPaste={e => {
          const pasted = Array.from(e.clipboardData?.files ?? []).find(f => f.type.startsWith('image/'))
          if (pasted) {
            e.preventDefault()
            accept(pasted)
          }
        }}
      >
        {hasCover ? (
          <>
            <img className="cover-picker-thumb" src={shownUrl} alt={file?.name ?? c.label} />
            <div className="cover-picker-meta">
              <strong title={file?.name ?? ''}>{file?.name ?? c.label}</strong>
              <div className="cover-picker-actions">
                <Button size="sm" variant="secondary" disabled={disabled} onClick={() => inputRef.current?.click()}>
                  <ImagePlus />{c.replace}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => {
                    if (file) accept(null)
                    else onRemoveExisting?.()
                  }}
                >
                  <Trash2 />{c.remove}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <button
            type="button"
            className="cover-picker-empty"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus aria-hidden="true" />
            <span>
              <strong>{c.drop}</strong>
              <small>{autoHint ?? c.hint}</small>
            </span>
          </button>
        )}
      </div>
      {err && <p className="cover-picker-err" role="alert">{c[err]}</p>}
    </div>
  )
}
