import type { DomainDto, TechniqueDto } from '@glim/contracts'
import { Plus, Search, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocale } from '../../i18n/locale.js'
import { filterTechniques } from '../search/useTaxonomySnapshot.js'
import { useTaxonomyCopy } from './copy.js'
import './taxonomy.css'

export interface TechniquePickerProps {
  techniques: readonly TechniqueDto[]
  domains?: readonly DomainDto[]
  value: string
  onChange: (techniqueId: string) => void
  onPropose?: (query: string) => void
  placeholder?: string | undefined
  ariaLabel?: string | undefined
  disabled?: boolean | undefined
  name?: string | undefined
}

export function TechniquePicker({
  techniques,
  domains = [],
  value,
  onChange,
  onPropose,
  placeholder,
  ariaLabel,
  disabled = false,
  name,
}: TechniquePickerProps) {
  const { locale } = useLocale()
  const c = useTaxonomyCopy()
  const listboxId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const composingRef = useRef(false)

  const activeTechniques = useMemo(
    () => techniques.filter(t => t.status === 'ACTIVE'),
    [techniques],
  )
  const domainById = useMemo(
    () => new Map(domains.map(d => [d.id, locale === 'en' ? d.nameEn : d.nameZh])),
    [domains, locale],
  )
  const selected = useMemo(
    () => activeTechniques.find(t => t.id === value) ?? null,
    [activeTechniques, value],
  )
  const filtered = useMemo(
    () => (query.trim() ? filterTechniques(activeTechniques, query) : activeTechniques).slice(0, 40),
    [activeTechniques, query],
  )

  const trimmed = query.trim()
  const showPropose = Boolean(onPropose)
  const totalOptions = filtered.length + (showPropose ? 1 : 0)

  useEffect(() => {
    setActiveIndex(0)
  }, [query, open])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  const displayName = (t: TechniqueDto) => (locale === 'en' ? t.nameEn : t.nameZh)
  const secondaryName = (t: TechniqueDto) => (locale === 'en' ? t.nameZh : t.nameEn)
  const displayValue = open ? query : (selected ? displayName(selected) : '')

  function selectItem(technique: TechniqueDto) {
    onChange(technique.id)
    setOpen(false)
    setQuery('')
  }

  function triggerPropose() {
    const q = trimmed
    setOpen(false)
    setQuery('')
    onPropose?.(q)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (composingRef.current || event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) { setOpen(true); return }
      if (totalOptions > 0) setActiveIndex(idx => (idx + 1) % totalOptions)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) { setOpen(true); return }
      if (totalOptions > 0) setActiveIndex(idx => (idx - 1 + totalOptions) % totalOptions)
    } else if (event.key === 'Enter') {
      if (!open) return
      event.preventDefault()
      event.stopPropagation()
      if (activeIndex < filtered.length && filtered[activeIndex]) {
        selectItem(filtered[activeIndex]!)
      } else if (showPropose) {
        triggerPropose()
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      setQuery('')
    }
  }

  return (
    <div className="tx-picker" ref={rootRef}>
      {name && <input type="hidden" name={name} value={value} />}
      <div className="tx-picker-box">
        <Search aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          className="tx-picker-input"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-label={ariaLabel ?? c.pickPlaceholder}
          placeholder={placeholder ?? c.pickPlaceholder}
          value={displayValue}
          disabled={disabled}
          onFocus={() => {
            if (!disabled) {
              setOpen(true)
              setQuery('')
            }
          }}
          onCompositionStart={() => { composingRef.current = true }}
          onCompositionEnd={() => { composingRef.current = false }}
          onChange={e => {
            setQuery(e.target.value)
            if (!open) setOpen(true)
          }}
          onKeyDown={handleKeyDown}
        />
        {selected && !disabled && (
          <button
            type="button"
            className="tx-picker-clear"
            aria-label={c.clearTechnique}
            onClick={() => {
              onChange('')
              setQuery('')
              inputRef.current?.focus()
            }}
          >
            <X />
          </button>
        )}
      </div>

      {open && !disabled && (
        <div className="tx-picker-pop" id={listboxId} role="listbox">
          <div className="tx-picker-list">
            {filtered.length === 0 ? (
              <div className="tx-picker-empty">{c.noMatches}</div>
            ) : filtered.map((tech, idx) => {
              const primary = displayName(tech)
              const secondary = secondaryName(tech)
              const dom = domainById.get(tech.domainId)
              return (
                <button
                  key={tech.id}
                  type="button"
                  role="option"
                  aria-selected={tech.id === value}
                  data-active={idx === activeIndex}
                  className="tx-picker-opt"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => selectItem(tech)}
                >
                  {dom && <span className="tx-picker-dom">{dom}</span>}
                  <span className="tx-picker-names">
                    <span>{primary}</span>
                    {secondary && secondary !== primary && <span className="tx-picker-sub">{secondary}</span>}
                  </span>
                  <span className="tx-picker-code">{tech.code}</span>
                </button>
              )
            })}
          </div>
          {showPropose && (
            <div className="tx-picker-foot">
              <button
                type="button"
                role="option"
                aria-selected={false}
                data-active={activeIndex === filtered.length}
                className="tx-picker-propose"
                onMouseEnter={() => setActiveIndex(filtered.length)}
                onMouseDown={e => e.preventDefault()}
                onClick={triggerPropose}
              >
                <Plus />
                <span>{trimmed ? c.proposeFromQuery(trimmed) : c.proposeNew}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
