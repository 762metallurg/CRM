import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from './ui/button.tsx'

export function Loading() {
  const { t } = useTranslation()
  const [slow, setSlow] = useState(false)
  // Free hosting sleeps when idle; say so instead of looking broken.
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <p role="status" className="p-8 text-center text-sm text-muted">
      {slow ? t('app.loadingSlow') : t('app.loading')}
    </p>
  )
}

export function LoadFailed() {
  const { t } = useTranslation()
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-8">
      <p className="text-sm">{t('app.failed')}</p>
      <Button variant="outline" onClick={() => window.location.reload()}>
        {t('app.retry')}
      </Button>
    </div>
  )
}
