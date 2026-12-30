import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ErrorBoundary } from '../ErrorBoundary.js'

describe('ErrorBoundary', () => {
  it('renders children normally when no error is thrown', () => {
    const html = renderToStaticMarkup(createElement(ErrorBoundary, null, createElement('p', null, 'Healthy view')))
    expect(html).toContain('Healthy view')
    expect(html).not.toContain('role="alert"')
  })

  it('switches into fallback state via getDerivedStateFromError without exposing error internals', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ hasError: true })
    const instance = new ErrorBoundary({ children: createElement('div') })
    instance.state = { hasError: true }
    const html = renderToStaticMarkup(instance.render() as ReturnType<typeof createElement>)
    expect(html).toContain('role="alert"')
    expect(html).toContain('重新加载')
    expect(html).toContain('返回发现页')
  })
})
