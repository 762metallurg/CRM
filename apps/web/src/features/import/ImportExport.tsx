import { useSearch } from '@tanstack/react-router'
import { Download, Upload } from 'lucide-react'
import { lazy, Suspense, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'

// The dialog brings the CSV parser with it, so both wait until someone imports.
const ImportDialog = lazy(() => import('./ImportDialog.tsx'))

/** CSV import and export actions shown in the contacts page header. */
export function ImportExport() {
  const { t, i18n } = useTranslation()
  const search = useSearch({ strict: false }) as { q?: string; sort?: string; owner?: string; active?: number }
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const importButton = useRef<HTMLSpanElement>(null)

  async function download() {
    setExporting(true)
    try {
      const { exportContacts } = await import('./export.ts')
      // The route has already checked these URL parameters.
      const count = await exportContacts(
        {
          q: search.q,
          sort: search.sort as 'name' | 'recent' | 'created' | undefined,
          ownerIds: search.owner ? [search.owner] : undefined,
          activeWithinDays: search.active,
        },
        i18n.language,
        t,
      )
      if (count === 0) toast(t('csv.nothingToExport'))
      else toast.success(t('csv.exported', { count }))
    } catch {
      toast.error(t('csv.exportFailed'))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <span ref={importButton} className="contents">
        <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setImporting(true)}>
          <Upload size={16} aria-hidden />
          {t('csv.import')}
        </Button>
      </span>
      <Button variant="outline" size="sm" disabled={exporting} onClick={() => void download()}>
        <Download size={16} aria-hidden />
        {exporting ? t('csv.exporting') : t('csv.export')}
      </Button>
      {importing && (
        <Suspense>
          <ImportDialog
            onClose={() => setImporting(false)}
            returnFocus={() => importButton.current?.querySelector('button')?.focus()}
          />
        </Suspense>
      )}
    </div>
  )
}
