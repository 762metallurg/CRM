import { useTranslation } from 'react-i18next'

export function PipelineSkeleton() {
  const { t } = useTranslation()
  return (
    <div role="status">
      <span className="sr-only">{t('pipeline.loading')}</span>
      <div aria-hidden className="motion-safe:animate-pulse">
        <div className="h-10 max-w-xs rounded-lg bg-line" />
        <div className="mt-4 flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-4">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="h-10 rounded-lg bg-line" />
          ))}
        </div>
      </div>
    </div>
  )
}
