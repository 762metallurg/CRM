import { QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { NotFound } from './components/NotFound.tsx'
import { LoadFailed, Loading } from './components/Status.tsx'
import { i18n, i18nReady } from './lib/i18n.ts'
import { queryClient } from './lib/trpc.ts'
import { routeTree } from './routeTree.gen.ts'
import './styles.css'

const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  defaultPendingComponent: Loading,
  defaultPendingMs: 200,
  defaultErrorComponent: LoadFailed,
  defaultNotFoundComponent: NotFound,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

const app = createRoot(root)
// Without its dictionary the page would show keys: it is loaded again, once. A second failure draws anyway,
// which is better than a blank page.
void i18nReady.finally(() => {
  if (!i18n.hasResourceBundle(i18n.language, 'translation') && !sessionStorage.getItem('reloaded')) {
    sessionStorage.setItem('reloaded', '1')
    return window.location.reload()
  }
  sessionStorage.removeItem('reloaded')
  app.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
})
