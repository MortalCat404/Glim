import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, Outlet, useMatches } from '@tanstack/react-router'
import { GlimAnimatedMark } from '../components/ui/BrandLockup.js'
import { Button } from '../components/ui/Button.js'
import { useLocale } from '../i18n/locale.js'
import { AppShell } from '../layouts/AppShell.js'
import { AuthLayout } from '../layouts/AuthLayout.js'
import { ApiClientError, authApi } from '../lib/api-client.js'
import { authErrorKey } from './auth/validators.js'

function LoginRedirect() {
  // Snapshot the requested URL, without subscribing to the pending login navigation.
  const { pathname, search } = window.location
  return <Navigate to="/login" search={pathname === '/' ? {} : { next: pathname + search }} replace />
}

export function Workspace() {
  const { t } = useLocale()
  const adminPage = useMatches({ select: matches => matches.some(match => match.fullPath === '/admin') })
  const session = useQuery({
    queryKey: ['session'],
    queryFn: ({ signal }) => authApi.me(signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
  if (session.isPending) {
    return (
      <div className="session-check" role="status" aria-live="polite">
        <div className="session-check-mark" aria-hidden="true">
          <GlimAnimatedMark
            className="session-check-svg"
            flapClassName="session-check-flap"
            sheenClassName="session-check-sheen"
            ringClassName="session-check-ring"
            sparkClassName="session-check-spark"
            ringStrokeWidth={6}
            sheenOpacity={0.85}
          />
        </div>
        <span className="session-check-label">
          <span className="session-check-dot" aria-hidden="true" />
          <span>{t('session_check')}</span>
        </span>
      </div>
    )
  }
  if (session.isError) {
    if (session.error instanceof ApiClientError && session.error.status === 401) {
      return <LoginRedirect />
    }
    return (
      <AuthLayout>
        <p role="alert">{t(authErrorKey(session.error))}</p>
        <Button onClick={() => void session.refetch()}>{t('retry')}</Button>
        <Link to="/login" replace className="text-center text-brand-fg">{t('back_to_login')}</Link>
      </AuthLayout>
    )
  }
  const user = session.data
  if (user.status !== 'ACTIVE') return <LoginRedirect />
  if (adminPage && user.role !== 'ADMIN' && user.role !== 'CURATOR') return <Navigate to="/discover" replace />
  return <AppShell key={user.id} user={user}><Outlet /></AppShell>
}
