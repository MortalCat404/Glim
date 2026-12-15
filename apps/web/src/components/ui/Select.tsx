import { Select as BaseSelect } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'
import {
  Children, Fragment, isValidElement, useEffect, useMemo, useRef, useState,
  type ChangeEvent, type ComponentProps, type ReactElement, type ReactNode,
} from 'react'

export type SelectIndicator = 'ok' | 'warn' | 'danger'

interface OptionProps {
  value?: string | number
  disabled?: boolean
  title?: string
  children?: ReactNode
  'data-indicator'?: SelectIndicator
}

interface ParsedOption {
  value: string
  label: string
  disabled?: boolean | undefined
  title?: string | undefined
  indicator?: SelectIndicator | undefined
}

interface ParsedGroup {
  label: string
  options: ParsedOption[]
}

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

function collectOptions(children: ReactNode): Array<ParsedOption | ParsedGroup> {
  const result: Array<ParsedOption | ParsedGroup> = []
  Children.forEach(children, child => {
    if (!isValidElement(child)) return
    if (child.type === Fragment) {
      result.push(...collectOptions((child.props as { children?: ReactNode }).children))
      return
    }
    if (child.type === 'optgroup') {
      const props = child.props as { label?: string; children?: ReactNode }
      const nested = collectOptions(props.children).filter((entry): entry is ParsedOption => 'value' in entry)
      if (nested.length > 0) result.push({ label: props.label ?? '', options: nested })
      return
    }
    if (child.type === 'option') {
      const props = child.props as OptionProps
      const label = textOf(props.children)
      const value = props.value !== undefined ? String(props.value) : label
      result.push({
        value,
        label,
        disabled: Boolean(props.disabled),
        title: props.title,
        indicator: props['data-indicator'],
      })
    }
  })
  return result
}

function flatten(entries: Array<ParsedOption | ParsedGroup>): ParsedOption[] {
  const flat: ParsedOption[] = []
  for (const entry of entries) {
    if ('options' in entry) flat.push(...entry.options)
    else flat.push(entry)
  }
  return flat
}

export type SelectProps = Omit<ComponentProps<'select'>, 'size' | 'multiple' | 'value' | 'defaultValue'> & {
  size?: 'sm' | 'form' | undefined
  indicator?: SelectIndicator | undefined
  value?: string | undefined
  defaultValue?: string | undefined
}

function SelectItemRow({ opt }: { opt: ParsedOption }) {
  return (
    <BaseSelect.Item value={opt.value} disabled={opt.disabled} title={opt.title} className="select-item">
      {opt.indicator && (
        <span className="select-item-dot" aria-hidden="true" style={{ background: `var(--${opt.indicator})` }} />
      )}
      <BaseSelect.ItemText className="select-item-text">{opt.label}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator className="select-item-check">
        <Check aria-hidden="true" />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  )
}

export function Select({
  size = 'form',
  indicator,
  className = '',
  children,
  value,
  defaultValue,
  onChange,
  name,
  form,
  id,
  required,
  disabled,
  autoComplete,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...rest
}: SelectProps) {
  const entries = useMemo(() => collectOptions(children), [children])
  const allOptions = useMemo(() => flatten(entries), [entries])

  // A disabled empty <option value="" disabled>...</option> acts as a true placeholder.
  const placeholderOption = allOptions.find(opt => opt.value === '' && opt.disabled)
  const placeholderLabel = placeholderOption?.label
  const selectableEntries = useMemo(() => {
    if (!placeholderOption) return entries
    return entries
      .map(entry => ('options' in entry
        ? { ...entry, options: entry.options.filter(opt => opt !== placeholderOption) }
        : entry))
      .filter(entry => ('options' in entry ? entry.options.length > 0 : entry !== placeholderOption))
  }, [entries, placeholderOption])

  const itemsMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const opt of allOptions) map[opt.value] = opt.label
    return map
  }, [allOptions])

  const isControlled = value !== undefined
  const fallbackInitial = defaultValue ?? allOptions[0]?.value ?? ''
  const [uncontrolledValue, setUncontrolledValue] = useState(fallbackInitial)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const initialRef = useRef(fallbackInitial)
  initialRef.current = fallbackInitial

  useEffect(() => {
    if (isControlled) return
    const formEl = form ? document.getElementById(form) : wrapRef.current?.closest('form')
    if (!formEl) return
    const handleReset = () => setUncontrolledValue(initialRef.current)
    formEl.addEventListener('reset', handleReset)
    return () => formEl.removeEventListener('reset', handleReset)
  }, [isControlled, form])

  const currentStr = isControlled ? value : uncontrolledValue
  const isPlaceholderSelected = Boolean(placeholderOption) && currentStr === ''

  const normalize = (raw: string): string | null => (placeholderOption && raw === '' ? null : raw)

  // Forward only safe data-* attributes (e.g. data-license) onto the trigger.
  const dataProps: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(rest)) {
    if (key.startsWith('data-')) dataProps[key] = val
  }

  return (
    <span ref={wrapRef} className={`select-wrap ${size}`}>
      <BaseSelect.Root
        modal={false}
        name={name}
        form={form}
        id={id}
        autoComplete={autoComplete}
        required={required}
        disabled={disabled}
        items={itemsMap}
        value={normalize(currentStr)}
        onValueChange={next => {
          const nextStr = next ?? ''
          if (!isControlled) setUncontrolledValue(nextStr)
          onChange?.({
            target: { value: nextStr, name: name ?? '' },
            currentTarget: { value: nextStr, name: name ?? '' },
          } as ChangeEvent<HTMLSelectElement>)
        }}
      >
        <BaseSelect.Trigger
          className={`select-trigger ${size} ${className}`.trim()}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid}
          data-value={currentStr}
          data-empty-placeholder={isPlaceholderSelected ? '' : undefined}
          {...dataProps}
        >
          {indicator && (
            <span className="select-dot" aria-hidden="true" style={{ background: `var(--${indicator})` }} />
          )}
          <BaseSelect.Value className="select-value" placeholder={placeholderLabel}>
            {(selected: string | null) => {
              const key = selected ?? ''
              if (placeholderLabel && key === '') return placeholderLabel
              return itemsMap[key] ?? placeholderLabel ?? key
            }}
          </BaseSelect.Value>
          <BaseSelect.Icon className="select-chevron">
            <ChevronDown aria-hidden="true" />
          </BaseSelect.Icon>
        </BaseSelect.Trigger>
        <BaseSelect.Portal>
          <BaseSelect.Positioner
            className="select-positioner"
            side="bottom"
            align="start"
            sideOffset={6}
            collisionPadding={10}
            alignItemWithTrigger={false}
          >
            <BaseSelect.Popup className="select-popup">
              <BaseSelect.List className="select-list">
                {selectableEntries.map((entry, idx): ReactElement => (
                  'options' in entry ? (
                    <BaseSelect.Group key={`g-${idx}`} className="select-group">
                      {entry.label && <BaseSelect.GroupLabel className="select-group-label">{entry.label}</BaseSelect.GroupLabel>}
                      {entry.options.map(opt => <SelectItemRow key={opt.value} opt={opt} />)}
                    </BaseSelect.Group>
                  ) : (
                    <SelectItemRow key={entry.value} opt={entry} />
                  )
                ))}
              </BaseSelect.List>
            </BaseSelect.Popup>
          </BaseSelect.Positioner>
        </BaseSelect.Portal>
      </BaseSelect.Root>
    </span>
  )
}
