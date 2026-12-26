import { useSearch } from '@tanstack/react-router'
import { Download } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { idList } from '../../lib/search-params.ts'

const ExportDialog = lazy(() => import('./ExportDialog.tsx'))

/** The export action of the contacts page. It exports what the list's filters match, in the list's order. */
export function ExportButton() {
  const { t } = useTranslation()
  const search = useSearch({ strict: false }) as { q?: string; sort?: string; owner?: string; active?: number }
  const [open, setOpen] = useState(false)
  // The dialog stays mounted after its first use, so that closing it can hand the focus back.
  const [used, setUsed] = useState(false)

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => {
          setUsed(true)
          setOpen(true)
        }}
      >
        <Download size={16} aria-hidden />
        {t('export.button')}
      </Button>
      {used && (
        <Suspense>
          <ExportDialog
            open={open}
            onOpenChange={setOpen}
            // The route has already checked these URL parameters.
            filters={{
              q: search.q,
              sort: search.sort as 'name' | 'recent' | 'created' | undefined,
              ownerIds: search.owner ? idList(search.owner) : undefined,
              activeWithinDays: search.active,
            }}
          />
        </Suspense>
      )}
    </>
  )
}
