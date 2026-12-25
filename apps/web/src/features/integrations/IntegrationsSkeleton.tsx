import { useTranslation } from 'react-i18next'

export function IntegrationsSkeleton() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="sr-only">
        {t('integrations.loading')}
      </p>
      {[0, 1].map((card) => (
        <div key={card} aria-hidden className="rounded-xl border border-line bg-surface p-4 motion-safe:animate-pulse">
          <div className="h-4 w-32 rounded bg-line" />
          <div className="mt-4 h-3.5 w-2/3 rounded bg-line" />
          <div className="mt-4 h-10 rounded-lg bg-line" />
        </div>
      ))}
    </div>
  )
}
