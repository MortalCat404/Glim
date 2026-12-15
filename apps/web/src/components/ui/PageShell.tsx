import type { ComponentProps, ReactNode } from 'react'

export function PageShell({ className = '', ...props }: ComponentProps<'section'>) {
  return <section className={`page-shell ${className}`.trim()} {...props} />
}

export function PageHeader({ title, description, actions }: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return <header className="page-header">
    <div>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className="page-actions">{actions}</div>}
  </header>
}
