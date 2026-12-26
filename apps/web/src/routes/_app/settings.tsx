import { type GoogleConnectResult, googleConnectResults } from '@nytka/shared/constants'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { PageTitle } from '../../components/Page.tsx'
import { LanguageSwitcher, ThemeToggle } from '../../components/Preferences.tsx'
import { Button } from '../../components/ui/button.tsx'
import { ShortcutsToggle } from '../../features/command/ShortcutsToggle.tsx'
import { openHelp } from '../../features/command/store.ts'
import { IntegrationsSkeleton } from '../../features/integrations/IntegrationsSkeleton.tsx'
import { PipelineSkeleton } from '../../features/pipelines/PipelineSkeleton.tsx'
import { WorkspaceLinks } from '../../features/pipelines/WorkspaceLinks.tsx'
import { useIsOwner } from '../../lib/role.ts'
import { idParam } from '../../lib/search-params.ts'
import { useDocumentTitle } from '../../lib/title.ts'

// Brings the drag-and-drop library, so it is loaded only when asked for.
const PipelineSettings = lazy(() => import('../../features/pipelines/PipelineSettings.tsx'))
const IntegrationsSettings = lazy(() => import('../../features/integrations/IntegrationsSettings.tsx'))
const TeamSettings = lazy(() => import('../../features/team/TeamSettings.tsx'))

interface SettingsSearch {
  /** General settings when absent. */
  section?: 'team' | 'pipelines' | 'integrations'
  pipeline?: string
  /** How an attempt to connect Google ended. */
  google?: GoogleConnectResult
}

export const Route = createFileRoute('/_app/settings')({
  validateSearch: (search: Record<string, unknown>): SettingsSearch => ({
    section: (['team', 'pipelines', 'integrations'] as const).find((section) => section === search.section),
    pipeline: idParam(search.pipeline),
    google: googleConnectResults.find((result) => result === search.google),
  }),
  component: SettingsPage,
})

const titles = { team: 'team.title', pipelines: 'pipeline.title', integrations: 'integrations.title' } as const

const sectionLink = 'flex min-h-9 items-center rounded-lg px-3 text-sm text-muted hover:bg-accent-soft hover:text-ink'
const currentSection = { className: 'bg-accent-soft font-medium !text-ink' }

function SettingsPage() {
  const { t } = useTranslation()
  const { section, pipeline, google } = Route.useSearch()
  const navigate = Route.useNavigate()
  const owner = useIsOwner()
  useDocumentTitle(t('nav.settings'))
  return (
    <>
      <PageTitle>{t('nav.settings')}</PageTitle>
      <div className="mt-6 md:grid md:grid-cols-[10rem_minmax(0,1fr)] md:items-start md:gap-6">
        <nav aria-label={t('pipeline.sections')} className="hidden flex-col gap-0.5 md:flex">
          <Link
            to="/settings"
            search={{}}
            activeOptions={{ exact: true }}
            className={sectionLink}
            activeProps={currentSection}
          >
            {t('pipeline.general')}
          </Link>
          {owner && (
            <>
              <Link to="/settings" search={{ section: 'team' }} className={sectionLink} activeProps={currentSection}>
                {t('team.title')}
              </Link>
              <Link
                to="/settings"
                search={{ section: 'pipelines' }}
                className={sectionLink}
                activeProps={currentSection}
              >
                {t('pipeline.title')}
              </Link>
            </>
          )}
          <Link
            to="/settings"
            search={{ section: 'integrations' }}
            className={sectionLink}
            activeProps={currentSection}
          >
            {t('integrations.title')}
          </Link>
        </nav>

        {section ? (
          <div className="max-w-3xl">
            <Link to="/settings" search={{}} className="mb-3 flex min-h-8 w-fit items-center gap-1 text-sm md:hidden">
              <ChevronLeft size={16} aria-hidden />
              {t('pipeline.back')}
            </Link>
            <h2 className="mb-3 text-lg font-semibold md:sr-only">{t(titles[section])}</h2>
            {section !== 'integrations' && !owner ? (
              <p className="text-sm text-muted">{t('team.ownerOnly')}</p>
            ) : section === 'team' ? (
              <Suspense fallback={<PipelineSkeleton />}>
                <TeamSettings />
              </Suspense>
            ) : section === 'pipelines' ? (
              <Suspense fallback={<PipelineSkeleton />}>
                <PipelineSettings
                  selected={pipeline}
                  onSelect={(id) => void navigate({ search: (now) => ({ ...now, pipeline: id }), replace: true })}
                />
              </Suspense>
            ) : (
              <Suspense fallback={<IntegrationsSkeleton />}>
                <IntegrationsSettings
                  googleResult={google}
                  onDismissResult={() =>
                    void navigate({ search: (now) => ({ ...now, google: undefined }), replace: true })
                  }
                />
              </Suspense>
            )}
          </div>
        ) : (
          <div className="max-w-md">
            <section className="rounded-xl border border-line bg-surface p-4 md:p-6">
              <h2 className="font-semibold">{t('pipeline.interface')}</h2>
              <dl className="mt-3 grid grid-cols-2 items-center gap-4 text-sm">
                <dt>{t('settings.language')}</dt>
                <dd>
                  <LanguageSwitcher />
                </dd>
                <dt>{t('settings.theme')}</dt>
                <dd>
                  <ThemeToggle />
                </dd>
              </dl>
              <div className="mt-4 border-t border-line pt-4">
                <ShortcutsToggle />
                <Button variant="link" size="sm" className="mt-1 px-0" onClick={openHelp}>
                  {t('command.help')}
                </Button>
              </div>
            </section>
            <WorkspaceLinks />
          </div>
        )}
      </div>
    </>
  )
}
