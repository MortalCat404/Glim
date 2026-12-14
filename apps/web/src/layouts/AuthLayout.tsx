import type { ReactNode } from 'react'
import { BrandMark } from '../components/ui/BrandMark.js'
import { Preferences } from './Preferences.js'

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-layout">
      <div className="auth-tools flex items-center gap-2"><Preferences /></div>
      <section className="auth-card">
        <BrandMark />
        {children}
      </section>
    </main>
  )
}
