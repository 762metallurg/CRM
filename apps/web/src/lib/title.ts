import { useEffect } from 'react'

/** Pass a translated name; it updates when the language changes. */
export function useDocumentTitle(page: string) {
  useEffect(() => {
    document.title = `${page} · Nytka`
  }, [page])
}
