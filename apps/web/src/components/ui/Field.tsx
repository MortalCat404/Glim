import { Field as BaseField } from '@base-ui/react/field'
import type { ReactNode } from 'react'

interface FieldProps {
  label: string
  error?: string | undefined
  children: ReactNode
}

export function Field({ label, error, children }: FieldProps) {
  return (
    <BaseField.Root className="field" invalid={!!error}>
      <BaseField.Label>{label}</BaseField.Label>
      {children}
      {error && <BaseField.Error match role="alert" className="error">{error}</BaseField.Error>}
    </BaseField.Root>
  )
}
