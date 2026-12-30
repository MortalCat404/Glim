import { X } from 'lucide-react'
import { useRef, useState } from 'react'
import './taxonomy.css'

export interface AliasTokenInputProps {
  values: string[]
  onChange: (next: string[]) => void
  placeholder?: string | undefined
  ariaLabel?: string | undefined
  disabled?: boolean | undefined
}

function dedupeAppend(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing.map(v => v.normalize('NFKC').trim().toLowerCase()))
  const next = [...existing]
  for (const raw of incoming) {
    const clean = raw.trim()
    if (!clean) continue
    const key = clean.normalize('NFKC').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    next.push(clean)
  }
  return next
}

export function AliasTokenInput({
  values,
  onChange,
  placeholder,
  ariaLabel,
  disabled = false,
}: AliasTokenInputProps) {
  const [draft, setDraft] = useState('')
  const composingRef = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  function commitRaw(raw: string) {
    const parts = raw.split(/[,，\n]/).map(s => s.trim()).filter(Boolean)
    if (!parts.length) return
    onChange(dedupeAppend(values, parts))
    setDraft('')
  }

  return (
    <div className="tx-tokens" onClick={() => inputRef.current?.focus()}>
      {values.map(token => (
        <span key={token} className="tx-token">
          <span>{token}</span>
          {!disabled && (
            <button
              type="button"
              aria-label={`Remove ${token}`}
              onClick={e => {
                e.stopPropagation()
                onChange(values.filter(item => item !== token))
              }}
            >
              <X style={{ width: 12, height: 12 }} />
            </button>
          )}
        </span>
      ))}
      <input
        ref={inputRef}
        type="text"
        className="tx-token-input"
        aria-label={ariaLabel}
        placeholder={values.length ? '' : placeholder}
        value={draft}
        disabled={disabled}
        onCompositionStart={() => { composingRef.current = true }}
        onCompositionEnd={() => { composingRef.current = false }}
        onChange={e => {
          const val = e.target.value
          if (!composingRef.current && /[,，]/.test(val)) {
            commitRaw(val)
          } else {
            setDraft(val)
          }
        }}
        onPaste={e => {
          const text = e.clipboardData.getData('text')
          if (/[,，\n]/.test(text)) {
            e.preventDefault()
            commitRaw(draft + ',' + text)
          }
        }}
        onKeyDown={e => {
          if (composingRef.current || e.nativeEvent.isComposing) return
          if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
            if (draft.trim()) {
              e.preventDefault()
              e.stopPropagation()
              commitRaw(draft)
            }
          } else if (e.key === 'Backspace' && !draft && values.length > 0) {
            e.preventDefault()
            onChange(values.slice(0, -1))
          }
        }}
        onBlur={() => {
          if (!composingRef.current && draft.trim()) commitRaw(draft)
        }}
      />
    </div>
  )
}
