import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useIsOwner } from '../../lib/role.ts'
import { trpc } from '../../lib/trpc.ts'
import { PhoneIntegrationsLink } from '../integrations/PhoneLink.tsx'

/** How a phone, which has no room for a list of sections, gets to the others. */
export function WorkspaceLinks() {
  const { t } = useTranslation()
  const owner = useIsOwner()
  const pipelines = useQuery(trpc.pipelines.list.queryOptions()).data
  const [first] = pipelines ?? []
  return (
    <section className="mt-4 rounded-xl border border-line bg-surface p-4 md:hidden">
      <h2 className="font-semibold">{t('pipeline.workspace')}</h2>
      {owner && (
        <>
          <Link
            to="/settings"
            search={{ section: 'team' }}
            className="mt-1 flex min-h-12 items-center justify-between gap-2 rounded-lg text-sm"
          >
            {t('team.title')}
            <ChevronRight size={18} aria-hidden />
          </Link>
          <Link
            to="/settings"
            search={{ section: 'pipelines' }}
            className="mt-1 flex min-h-12 items-center justify-between gap-2 rounded-lg text-sm"
          >
            <span>
              <span className="block">{t('pipeline.title')}</span>
              {first && (
                <span className="block text-muted">
                  {pipelines && pipelines.length > 1
                    ? t('pipeline.pipelineCount', { count: pipelines.length })
                    : t('pipeline.stageCount', { count: first.stages.length })}
                </span>
              )}
            </span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        </>
      )}
      <PhoneIntegrationsLink />
    </section>
  )
}
