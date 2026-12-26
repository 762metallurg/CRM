import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { cn } from '../../lib/cn.ts'
import { formatWhen } from '../../lib/format.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { type Run, useRuns } from './data.ts'

const statusStyle = {
  success: 'bg-success-soft text-success',
  skipped: 'border border-line text-muted',
  failed: 'bg-danger/10 text-danger',
}

export function RunLog() {
  const { t } = useTranslation()
  const id = useId()
  const log = useRuns()
  const runs = log.data

  return (
    <section aria-labelledby={id} className="rounded-xl border border-line bg-surface p-4">
      <h2 id={id} className="font-semibold">
        {t('automation.log.title')}
      </h2>
      {log.isPending && (
        <p role="status" className="mt-2 text-sm text-muted">
          {t('app.loading')}
        </p>
      )}
      {log.isError && !runs && (
        <LoadError
          message={t('automation.log.loadFailed')}
          retry={t('automation.retry')}
          onRetry={() => void log.refetch()}
        />
      )}
      {runs?.length === 0 && <p className="mt-2 text-sm text-muted">{t('automation.log.empty')}</p>}
      <ul className="divide-y divide-line">
        {runs?.map((run) => (
          <Entry key={run.id} run={run} />
        ))}
      </ul>
    </section>
  )
}

function Entry({ run }: { run: Run }) {
  const { t, i18n } = useTranslation()
  const openRecord = useOpenRecord()
  const locale = i18n.language === 'uk' ? 'uk' : 'en'
  const link = 'flex min-h-8 items-center text-xs text-accent hover:underline'

  return (
    <li className="flex items-start justify-between gap-2 py-3">
      <div className="min-w-0 text-sm">
        <p className="break-words">
          {run.subject}
          {run.reason && <span>: {t(`automation.log.reasons.${run.reason}`)}</span>}
        </p>
        <p className="text-xs text-muted">
          {run.ruleName} · {formatWhen(run.createdAt, locale)}
        </p>
        {run.dealId ? (
          <button type="button" className={link} onClick={() => void openRecord({ dealId: run.dealId as string })}>
            {t('automation.log.openDeal')}
          </button>
        ) : (
          run.conversationId && (
            <Link to="/inbox" search={{ chat: run.conversationId }} className={link}>
              {t('automation.log.openChat')}
            </Link>
          )
        )}
      </div>
      <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium', statusStyle[run.status])}>
        {t(`automation.log.${run.status}`)}
      </span>
    </li>
  )
}
