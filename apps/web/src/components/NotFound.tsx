import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useDocumentTitle } from '../lib/title.ts'
import { PageTitle } from './Page.tsx'

export function NotFound() {
  const { t } = useTranslation()
  useDocumentTitle(t('notFound.title'))
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <PageTitle>{t('notFound.title')}</PageTitle>
      <p className="max-w-md text-sm text-muted">{t('notFound.body')}</p>
      <Link to="/" className="text-sm font-medium text-accent underline underline-offset-4">
        {t('notFound.home')}
      </Link>
    </main>
  )
}
