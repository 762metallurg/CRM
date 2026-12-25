import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { PageTitle } from '../../components/Page.tsx'
import { LanguageSwitcher, ThemeToggle } from '../../components/Preferences.tsx'
import { useDocumentTitle } from '../../lib/title.ts'

export const Route = createFileRoute('/_app/settings')({ component: SettingsPage })

function SettingsPage() {
  const { t } = useTranslation()
  useDocumentTitle(t('nav.settings'))
  return (
    <>
      <PageTitle>{t('nav.settings')}</PageTitle>
      <dl className="mt-6 grid max-w-md grid-cols-2 items-center gap-4 rounded-xl border border-line bg-surface p-6 text-sm">
        <dt>{t('settings.language')}</dt>
        <dd>
          <LanguageSwitcher />
        </dd>
        <dt>{t('settings.theme')}</dt>
        <dd>
          <ThemeToggle />
        </dd>
      </dl>
    </>
  )
}
