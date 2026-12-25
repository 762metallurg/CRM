import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { EmptyState, PageTitle } from '../../components/Page.tsx'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'

export const Route = createFileRoute('/_app/')({ component: Today })

function Today() {
  const { t } = useTranslation()
  const { data } = useSuspenseQuery(trpc.identity.me.queryOptions())
  useDocumentTitle(t('nav.today'))
  return (
    <>
      <PageTitle>{t('today.greeting', { name: data.user.name })}</PageTitle>
      <p className="mt-1 text-sm text-muted">{t('today.workspace', { name: data.workspace.name })}</p>
      <EmptyState title={t('today.emptyTitle')} body={t('today.emptyBody')} />
    </>
  )
}
