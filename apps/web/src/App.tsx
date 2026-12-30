import { lazy } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createRootRoute, createRoute, createRouter, defaultStringifySearch, lazyRouteComponent, Navigate, Outlet, RouterProvider,
} from '@tanstack/react-router'
import { BrandTransitionProvider } from './components/transition/BrandTransition.js'
import { ErrorBoundary } from './components/ui/ErrorBoundary.js'
import { ToastProvider } from './components/ui/Toast.js'
import { LocaleProvider } from './i18n/locale.js'
import { validateFilters } from './layouts/navigation.js'
import { AuthPage } from './routes/auth/AuthPage.js'
import { OAuthConsentPage } from './routes/auth/OAuthConsentPage.js'
import { ThemeProvider } from './styles/theme.js'

const client = new QueryClient()
const WorkspacePage = lazy(async () => ({ default: (await import('./routes/WorkspacePage.js')).WorkspacePage }))
const home = () => <Navigate to="/discover" search={previous => validateFilters(previous)} replace />
const root = createRootRoute({ component: Outlet, notFoundComponent: home })
const index = createRoute({ getParentRoute: () => root, path: '/', component: home })
const login = createRoute({
  getParentRoute: () => root, path: '/login', component: () => <AuthPage mode="login" />,
})
const invite = createRoute({
  getParentRoute: () => root, path: '/invite/$token',
  component: function Invite() {
    const { token } = invite.useParams()
    return <AuthPage mode="invite" key={token} token={token} />
  },
})
const reset = createRoute({
  getParentRoute: () => root, path: '/reset-password/$token',
  component: function Reset() {
    const { token } = reset.useParams()
    return <AuthPage mode="reset" key={token} token={token} />
  },
})
const oauthConsent = createRoute({
  getParentRoute: () => root, path: '/oauth/consent', component: () => <OAuthConsentPage />,
})
const workspace = createRoute({
  getParentRoute: () => root, id: 'workspace',
  component: lazyRouteComponent(() => import('./routes/Workspace.js'), 'Workspace'),
})
const pages = (['discover', 'library', 'inbox', 'collections', 'me', 'agents', 'admin'] as const).map(page =>
  createRoute({
    getParentRoute: () => workspace,
    path: page,
    validateSearch: validateFilters,
    component: () => <WorkspacePage page={page} />,
  }))
const asset = createRoute({
  getParentRoute: () => workspace, path: 'assets/$assetId',
  component: lazyRouteComponent(() => import('./routes/AssetDeepLinkPage.js'), 'AssetDeepLinkPage'),
})
const routeTree = root.addChildren([index, login, invite, reset, oauthConsent, workspace.addChildren([...pages, asset])])
const router = createRouter({
  routeTree, defaultGcTime: 0, defaultPreload: false,
  stringifySearch(search) {
    // Keep shared filter URLs readable and accept TanStack's array format on input.
    const params = { ...search }
    for (const key of ['domain', 'exclude', 'useTags', 'styleTags']) {
      if (Array.isArray(params[key])) params[key] = params[key].join(',')
    }
    return defaultStringifySearch(params)
  },
})

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}

export function App() {
  return (
    <ThemeProvider>
      <LocaleProvider>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <BrandTransitionProvider>
              <ErrorBoundary>
                <RouterProvider router={router} />
              </ErrorBoundary>
            </BrandTransitionProvider>
          </ToastProvider>
        </QueryClientProvider>
      </LocaleProvider>
    </ThemeProvider>
  )
}
