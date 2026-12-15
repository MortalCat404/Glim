import { Field as BaseField } from '@base-ui/react/field'
import type { ReactNode } from 'react'

interface FieldProps {
  label: ReactNode
  description?: ReactNode
  htmlFor?: string
  error?: string | undefined
  children: ReactNode
}

export function Field({ label, description, htmlFor, error, children }: FieldProps) {
  return (
    <BaseField.Root className="field" invalid={!!error}>
      <BaseField.Label {...(htmlFor && { htmlFor })}>{label}</BaseField.Label>
      {children}
      {description && <BaseField.Description className="field-description">{description}</BaseField.Description>}
      {error && <BaseField.Error match role="alert" className="error">{error}</BaseField.Error>}
    </BaseField.Root>
  )
}
