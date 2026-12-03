import { Suspense, useEffect, useMemo } from 'react'
import { HashRouter, Navigate, Route, Routes, matchPath, useLocation, useNavigate } from 'react-router-dom'
import { api } from './lib/api'
import { routes } from './routes'
import { useSettings } from './store/settings'
import Layout from './layout/Layout'
import ThemeEngine from './layout/ThemeEngine'
import ShortcutManager from './layout/ShortcutManager'
import { NotFound, RouteErrorBoundary, RouteSkeleton } from './layout/RouteStates'
import { startRoute } from './layout/startPage'
import styles from './App.module.css'

/** '/' → configured start page. */
function StartRedirect() {
  const settings = useSettings()
  return <Navigate to={startRoute(settings)} replace />
}

/** Routes opened from main: deep links, second instance, "open in new window". */
function NavigationBridge() {
  const navigate = useNavigate()
  useEffect(() => {
    return api.on('app:navigate', (route) => {
      if (typeof route !== 'string' || !route) return
      let target = route.trim()
      const hash = target.indexOf('#/')
      if (hash >= 0) target = target.slice(hash + 1)
      if (!target.startsWith('/')) target = `/${target}`
      navigate(target)
    })
  }, [navigate])
  return null
}

/**
 * Identity of a "page" for the enter animation / remount: the matched route
 * with its main params filled in, ignoring sub-tabs (channel tab, settings
 * section) and the query string, so switching tabs or search filters does
 * not remount the page.
 */
function usePageKey(): string {
  const { pathname } = useLocation()
  return useMemo(() => {
    for (const r of routes) {
      const m = matchPath({ path: r.path, end: true }, pathname)
      if (!m) continue
      const base = r.path.replace(/\/:(tab|section)$/, '')
      return base.replace(/:(\w+)/g, (_, name: string) => m.params[name] ?? '')
    }
    return pathname
  }, [pathname])
}

function AnimatedRoutes() {
  const location = useLocation()
  const pageKey = usePageKey()
  return (
    <div key={pageKey} className={styles.page}>
      <RouteErrorBoundary>
        <Suspense fallback={<RouteSkeleton />}>
          <Routes location={location}>
            <Route path="/" element={<StartRedirect />} />
            {routes.map(({ path, Component }) => (
              <Route key={path} path={path} element={<Component />} />
            ))}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    </div>
  )
}

export default function App() {
  return (
    <HashRouter>
      <ThemeEngine />
      <ShortcutManager />
      <NavigationBridge />
      <Layout>
        <AnimatedRoutes />
      </Layout>
    </HashRouter>
  )
}
