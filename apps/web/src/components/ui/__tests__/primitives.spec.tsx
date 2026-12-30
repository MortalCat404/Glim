import { readFileSync } from 'node:fs'
import type { ComponentProps, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { showReferenceToast } from '../../../features/detail/reference-ui.js'
import { LocaleProvider } from '../../../i18n/locale.js'
import { ConfirmDialog } from '../ConfirmDialog.js'
import { Select } from '../Select.js'
import { ToastProvider, pushToast } from '../Toast.js'

// Keep Base UI's real provider and viewport, rendering only the portal inline in Node.
const register = vi.hoisted(() => vi.fn())
vi.mock('@base-ui/react/toast', async load => {
  const { Toast } = await load<typeof import('@base-ui/react/toast')>()
  return { Toast: {
    ...Toast,
    Portal: ({ children }: { children: ReactNode }) => children,
    Provider: (props: ComponentProps<typeof Toast.Provider>) => {
      register(props.toastManager)
      return <Toast.Provider {...props} />
    },
  } }
})

describe('Shared UI regressions', () => {
  it('only dims genuinely disabled controls, including Base UI empty attributes', () => {
    const styles = readFileSync(new URL('../../../styles/index.css', import.meta.url), 'utf8')
    expect(styles).not.toMatch(/\[data-disabled\s*\]|\[data-disabled\s*=\s*["']?false/)
    const disabled = styles.match(/button:disabled[^{]+\{[^}]*\}/)?.[0]
    for (const selector of ['button:disabled', '[data-disabled=""]', '[data-disabled="true"]', '[aria-disabled="true"]']) {
      expect(disabled).toContain(selector)
    }
    expect(disabled).toContain('opacity: .5')
    const search = readFileSync(new URL('../../../features/search/search.css', import.meta.url), 'utf8')
    expect(search).toMatch(/\[cmdk-item\]:not\([^)]*\)\s*\{\s*opacity: 1;/)
  })

  it('scopes every license selector to the badge or corner, never the card or select', () => {
    const css = readFileSync(new URL('../../../styles/controls.css', import.meta.url), 'utf8')
    expect(css).toContain('.license-badge[data-license="COMMERCIAL"]')
    expect(css).toContain('.lic-corner[data-license="CONFIDENTIAL"]')
    expect(css.replace(/\.(license-badge|lic-corner)\[data-license/g, '')).not.toContain('[data-license')
  })

  it('sends reference actions and general messages to the same provider and single viewport', () => {
    expect(() => showReferenceToast('Before mount')).not.toThrow()
    const html = renderToStaticMarkup(<LocaleProvider><ToastProvider>Workspace</ToastProvider></LocaleProvider>)
    expect(html.match(/class="toasts"/g)).toHaveLength(1)
    expect(html).not.toMatch(/ref-toast|Before mount/)
    expect(register).toHaveBeenCalledOnce()
    const add = vi.spyOn(register.mock.calls[0]![0], 'add')
    const action = { label: 'Undo', onClick: vi.fn() }
    showReferenceToast('Removed', action)
    pushToast({ title: 'Saved', description: 'Spring' })
    expect(add).toHaveBeenCalledTimes(2)
    expect(add).toHaveBeenNthCalledWith(1, expect.objectContaining({ title: 'Removed', data: expect.objectContaining({ action }) }))
    expect(add).toHaveBeenNthCalledWith(2, expect.objectContaining({ title: 'Saved', description: 'Spring' }))

    const controlsCss = readFileSync(new URL('../../../styles/controls.css', import.meta.url), 'utf8')
    const viewportRule = controlsCss.match(/\.toasts\s*\{[^}]*\}/)?.[0] ?? ''
    expect(viewportRule).toContain('top:')
    expect(viewportRule).not.toContain('bottom:')
    expect(controlsCss).toContain('translateY(-10px)')
  })

  it('renders Apple-styled Base UI Select with semantic indicators, placeholder detection, and zero extra backdrop-filter', () => {
    const html = renderToStaticMarkup(
      <Select name="role" defaultValue="CURATOR" size="sm" indicator="warn" aria-label="角色">
        <option value="MEMBER" data-indicator="ok">成员</option>
        <option value="CURATOR" data-indicator="warn">策展人</option>
        <option value="ADMIN" data-indicator="danger">管理员</option>
      </Select>,
    )
    expect(html).toContain('class="select-wrap sm"')
    expect(html).toContain('class="select-trigger sm"')
    expect(html).toContain('role="combobox"')
    expect(html).toContain('data-value="CURATOR"')
    expect(html).toContain('策展人')
    expect(html).toContain('class="select-dot"')
    expect(html).not.toContain('data-empty-placeholder')

    const emptyHtml = renderToStaticMarkup(
      <Select name="targetId" required defaultValue="" aria-label="目标">
        <option value="" disabled>选择目标</option>
        <option value="t-1">缓慢推镜</option>
      </Select>,
    )
    expect(emptyHtml).toContain('data-empty-placeholder=""')
    expect(emptyHtml).toContain('选择目标')
    expect(emptyHtml).toContain('required=""')

    const controlsCss = readFileSync(new URL('../../../styles/controls.css', import.meta.url), 'utf8')
    const selectPopupRule = controlsCss.match(/\.select-popup\s*\{[^}]*\}/)?.[0] ?? ''
    expect(selectPopupRule).toContain('transform-origin: var(--transform-origin)')
    expect(selectPopupRule).not.toContain('backdrop-filter')
  })

  it('replaces native window.confirm popups with Apple-crafted ConfirmDialog and elevated Dialog styles', () => {
    const membersSrc = readFileSync(new URL('../../../features/admin/Members.tsx', import.meta.url), 'utf8')
    expect(membersSrc).not.toContain('window.confirm')
    expect(membersSrc).toContain('<ConfirmDialog')

    const controlsCss = readFileSync(new URL('../../../styles/controls.css', import.meta.url), 'utf8')
    expect(controlsCss).toContain('.alert-dialog')
    expect(controlsCss).toContain('.btn.danger-solid')
    expect(controlsCss).toContain('.dialog-body')

    const shellCss = readFileSync(new URL('../../../styles/shell.css', import.meta.url), 'utf8')
    expect(shellCss).toContain('.alert-backdrop')

    // ConfirmDialog renders cleanly in SSR without throwing
    expect(() => renderToStaticMarkup(
      <LocaleProvider>
        <ConfirmDialog open={false} tone="danger" title="Disable?" description="Revokes access."
          confirmLabel="Disable" onConfirm={vi.fn()} onClose={vi.fn()} />
      </LocaleProvider>,
    )).not.toThrow()
  })
})
