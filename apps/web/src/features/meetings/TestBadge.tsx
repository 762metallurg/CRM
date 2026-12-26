import { useTranslation } from 'react-i18next'

export function TestBadge() {
  const { t } = useTranslation()
  return (
    <span className="shrink-0 rounded-full bg-warning-soft px-1.5 text-xs font-medium text-warning">
      {t('meetings.test')}
    </span>
  )
}
