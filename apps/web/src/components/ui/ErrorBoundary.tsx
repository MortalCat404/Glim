import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
  onReset?: () => void
}

interface ErrorBoundaryState {
  hasError: boolean
}

function detectLocale(): 'zh-CN' | 'en' {
  try {
    if (typeof document !== 'undefined' && document.documentElement.lang === 'en') return 'en'
    if (typeof localStorage !== 'undefined' && localStorage.getItem('glim.locale') === 'en') return 'en'
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return 'zh-CN'
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Keep error details out of the rendered UI and browser storage.
  }

  private handleReload = () => {
    this.setState({ hasError: false })
    if (this.props.onReset) {
      this.props.onReset()
      return
    }
    if (typeof window !== 'undefined') window.location.reload()
  }

  private handleGoHome = () => {
    this.setState({ hasError: false })
    if (typeof window !== 'undefined') window.location.assign('/discover')
  }

  override render() {
    if (!this.state.hasError) return this.props.children
    const en = detectLocale() === 'en'
    return (
      <main
        role="alert"
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          background: 'var(--bg, #0b0a0f)',
          color: 'var(--text, #f1eef7)',
        }}
      >
        <section
          style={{
            width: '100%',
            maxWidth: '440px',
            padding: '28px',
            borderRadius: 'var(--r-lg, 16px)',
            border: '1px solid var(--line-2, rgb(240 236 248 / 13%))',
            background: 'var(--surface, #15131d)',
            boxShadow: 'var(--shadow-1, none)',
            display: 'grid',
            gap: '14px',
          }}
        >
          <h1 style={{ fontSize: '18px', fontWeight: 600, margin: 0 }}>
            {en ? 'Something went wrong' : '页面遇到意外错误'}
          </h1>
          <p style={{ fontSize: '14px', lineHeight: 1.6, margin: 0, color: 'var(--text-2, #b2abc0)' }}>
            {en
              ? 'An unexpected display error interrupted this view. Reload the page or return to Discover to continue.'
              : '当前视图渲染出现异常。你可以重新加载页面，或返回发现页继续浏览。'}
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', paddingTop: '4px' }}>
            <button type="button" className="btn primary" onClick={this.handleReload}>
              {en ? 'Reload page' : '重新加载'}
            </button>
            <button type="button" className="btn" onClick={this.handleGoHome}>
              {en ? 'Back to Discover' : '返回发现页'}
            </button>
          </div>
        </section>
      </main>
    )
  }
}
