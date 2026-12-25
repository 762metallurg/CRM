import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocumentTitle } from '../lib/title.ts'

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="text-2xl font-semibold tracking-tight">{children}</h1>
}

export function EmptyState({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="mt-6 rounded-xl border border-dashed border-line bg-surface p-10 text-center">
      <h2 className="font-medium">{title}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted">{body}</p>
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}

export function ComingSoon({
  section,
}: {
  section: 'inbox' | 'deals' | 'contacts' | 'companies' | 'tasks' | 'reports' | 'automations'
}) {
  const { t } = useTranslation()
  useDocumentTitle(t(`nav.${section}`))
  return (
    <>
      <PageTitle>{t(`nav.${section}`)}</PageTitle>
      <EmptyState title={t('soon.title')} body={t('soon.body')} />
    </>
  )
}
