import { Upload } from 'lucide-react'
import { lazy, Suspense, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { useIsDemo } from '../../lib/role.ts'

// The dialog brings the CSV parser with it, so both wait until someone imports.
const ImportDialog = lazy(() => import('./ImportDialog.tsx'))

/** The import action of the contacts page. */
export function ImportButton() {
  const { t } = useTranslation()
  const [importing, setImporting] = useState(false)
  const button = useRef<HTMLSpanElement>(null)
  const demo = useIsDemo()
  // The demo takes no files.
  if (demo) return null

  return (
    <>
      <span ref={button} className="contents">
        <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setImporting(true)}>
          <Upload size={16} aria-hidden />
          {t('csv.import')}
        </Button>
      </span>
      {importing && (
        <Suspense>
          <ImportDialog
            onClose={() => setImporting(false)}
            returnFocus={() => button.current?.querySelector('button')?.focus()}
          />
        </Suspense>
      )}
    </>
  )
}
