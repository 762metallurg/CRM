import { type Currency, conversionDays, currencies, type Locale, staleDealDays } from '@nytka/shared/constants'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { ArrowDown, ArrowUp, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { EmptyState, PageTitle } from '../../components/Page.tsx'
import { cn } from '../../lib/cn.ts'
import { dayOf } from '../../lib/due.ts'
import { formatMoney } from '../../lib/money.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'

const route = getRouteApi('/_app/reports')

export interface ReportsSearch {
  pipeline?: string
  /** "2026-12"; this month when absent. */
  month?: string
  currency?: Currency
}

type Report = inferOutput<typeof trpc.reports.get>

const monthsOffered = 12
const card = 'rounded-xl border border-line bg-surface p-4'
const select = 'min-h-10 max-w-full rounded-lg border border-control bg-surface px-2 text-sm'

/** This month and the ones before it, newest first. */
function recentMonths() {
  const date = new Date(`${dayOf().slice(0, 7)}-01T00:00:00Z`)
  return Array.from({ length: monthsOffered }, () => {
    const month = date.toISOString().slice(0, 7)
    date.setUTCMonth(date.getUTCMonth() - 1)
    return month
  })
}

function monthName(month: string, locale: Locale) {
  const date = new Date(`${month}-01T00:00:00Z`)
  const name = date.toLocaleDateString(locale, { month: 'long', timeZone: 'UTC' })
  return `${name.charAt(0).toLocaleUpperCase(locale)}${name.slice(1)} ${month.slice(0, 4)}`
}

/** "₴603K": large sums short enough to sit beside a bar. */
const shortMoney = (amount: number, currency: Currency, locale: Locale) =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(amount / 100)

const percent = (share: number, locale: Locale) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(share)

export function ReportsPage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const setSearch = (changes: ReportsSearch) =>
    void navigate({ search: (now) => ({ ...now, ...changes }), replace: true })
  useDocumentTitle(t('nav.reports'))

  const pipelines = useQuery(trpc.pipelines.list.queryOptions())
  const pipeline = pipelines.data?.find((p) => p.id === search.pipeline) ?? pipelines.data?.[0]
  const offered = recentMonths()
  const month = search.month ?? (offered[0] as string)
  const report = useQuery(
    trpc.reports.get.queryOptions(
      { pipelineId: pipeline?.id ?? '', month, currency: search.currency },
      // Always asked again on a visit: any change to a deal changes the figures.
      { enabled: !!pipeline, placeholderData: keepPreviousData, staleTime: 0 },
    ),
  )
  const failed = (pipelines.isError && !pipelines.data) || (report.isError && !report.data)
  const data = report.data

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{t('nav.reports')}</PageTitle>
        {pipeline && (
          <div className="flex max-w-full flex-wrap gap-2">
            <select
              aria-label={t('reports.pipeline')}
              className={cn(select, 'sm:min-w-48')}
              value={pipeline.id}
              onChange={(event) => setSearch({ pipeline: event.target.value })}
            >
              {pipelines.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label={t('reports.month')}
              className={select}
              value={month}
              onChange={(event) =>
                setSearch({ month: event.target.value === offered[0] ? undefined : event.target.value })
              }
            >
              {(offered.includes(month) ? offered : [...offered, month]).map((value) => (
                <option key={value} value={value}>
                  {monthName(value, locale)}
                </option>
              ))}
            </select>
            {data && data.currencies.length > 1 && (
              <select
                aria-label={t('reports.currency')}
                className={select}
                value={data.currency}
                onChange={(event) => setSearch({ currency: currencies.find((c) => c === event.target.value) })}
              >
                {data.currencies.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      {failed ? (
        <LoadError
          message={t('reports.loadFailed')}
          retry={t('reports.retry')}
          onRetry={() => void (pipeline ? report.refetch() : pipelines.refetch())}
        />
      ) : pipelines.data && !pipeline ? (
        <EmptyState title={t('reports.noPipelineTitle')} body={t('reports.noPipelineBody')}>
          <Link to="/deals" className="text-sm text-accent underline">
            {t('reports.toDeals')}
          </Link>
        </EmptyState>
      ) : !data ? (
        <Skeleton label={t('reports.loading')} />
      ) : (
        <Figures report={data} locale={locale} />
      )}
    </>
  )
}

function Skeleton({ label }: { label: string }) {
  return (
    <div role="status" className="mt-4 motion-safe:animate-pulse">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {['value', 'forecast', 'winRate', 'cycle'].map((key) => (
          <div key={key} className="h-28 rounded-xl bg-line" />
        ))}
      </div>
      <div aria-hidden className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="h-60 rounded-xl bg-line" />
        <div className="h-60 rounded-xl bg-line" />
      </div>
    </div>
  )
}

/** A change since the month before. Colour says whether it is good, the arrow which way it went. */
function Change({ value, text, lowerIsBetter }: { value: number; text: string; lowerIsBetter?: boolean }) {
  const { t } = useTranslation()
  const good = lowerIsBetter ? value < 0 : value > 0
  const Icon = value > 0 ? ArrowUp : ArrowDown
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-medium',
          good ? 'bg-success-soft text-success' : 'bg-danger/10 text-danger',
        )}
      >
        <Icon size={12} aria-hidden />
        <span className="sr-only">{t(value > 0 ? 'reports.up' : 'reports.down')}</span>
        {text}
      </span>
      {t('reports.previous')}
    </p>
  )
}

function Stat({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className={card}>
      <dt className="text-sm text-muted">{label}</dt>
      <dd>
        <span className="mt-1 block text-2xl font-semibold tracking-tight md:text-3xl">{value}</span>
        {children}
      </dd>
    </div>
  )
}

interface Bar {
  key: string
  label: string
  share: number
  value: string
  detail: string
}

/** One measure across stages: a single colour, and every value written out, so the list is also the table. */
function Bars({ title, hint, bars }: { title: string; hint: string; bars: Bar[] }) {
  return (
    <section className={card}>
      <h2 className="font-semibold">{title}</h2>
      <p className="text-xs text-muted">{hint}</p>
      <ul className="mt-3 flex flex-col gap-3 sm:gap-2">
        {bars.map((bar) => (
          <li
            key={bar.key}
            title={`${bar.label}: ${bar.detail}`}
            className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 rounded-md text-sm hover:bg-accent-soft sm:grid-cols-[9rem_1fr_5rem]"
          >
            <span className="min-w-0 truncate text-muted">{bar.label}</span>
            <span className="text-right tabular-nums sm:order-3">
              {bar.value}
              <span className="sr-only">, {bar.detail}</span>
            </span>
            <span aria-hidden className="col-span-2 sm:col-span-1">
              {bar.share > 0 && (
                <span
                  className="block h-2 min-w-1 rounded-r bg-accent sm:h-4"
                  style={{ width: `${bar.share * 100}%` }}
                />
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Figures({ report, locale }: { report: Report; locale: Locale }) {
  const { t } = useTranslation()
  const openRecord = useOpenRecord()
  const { now, before, currency, stale } = report

  const relative = (current: number, previous: number) => {
    const change = previous === 0 ? 0 : (current - previous) / previous
    // A change that would read as 0% is not one to show.
    if (Math.round(change * 100) === 0) return null
    return <Change value={change} text={percent(Math.abs(change), locale)} />
  }
  const rateChange =
    now.winRate !== null && before.winRate !== null ? Math.round((now.winRate - before.winRate) * 100) : 0
  const cycleChange = now.cycleDays !== null && before.cycleDays !== null ? now.cycleDays - before.cycleDays : 0
  const largest = Math.max(...report.stages.map((s) => s.amount), 0)
  const created = report.conversion.at(-1)?.total ?? 0

  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('reports.value')} value={shortMoney(now.value, currency, locale)}>
          {relative(now.value, before.value)}
        </Stat>
        <Stat label={t('reports.forecast')} value={shortMoney(now.forecast, currency, locale)}>
          {relative(now.forecast, before.forecast)}
        </Stat>
        <Stat label={t('reports.winRate')} value={now.winRate === null ? '—' : percent(now.winRate, locale)}>
          {now.winRate === null ? (
            <p className="mt-2 text-xs text-muted">{t('reports.noData')}</p>
          ) : (
            rateChange !== 0 && (
              <Change value={rateChange} text={t('reports.points', { value: Math.abs(rateChange) })} />
            )
          )}
        </Stat>
        <Stat
          label={t('reports.cycle')}
          value={now.cycleDays === null ? '—' : t('reports.days', { count: now.cycleDays })}
        >
          {cycleChange !== 0 && (
            <Change value={cycleChange} text={t('reports.days', { count: Math.abs(cycleChange) })} lowerIsBetter />
          )}
        </Stat>
      </dl>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Bars
          title={t('reports.byStage')}
          hint={t('reports.byStageHint', { currency })}
          bars={report.stages.map((s) => ({
            key: s.id,
            label: s.deleted ? t('reports.deletedStage', { name: s.name }) : s.name,
            share: largest ? s.amount / largest : 0,
            value: shortMoney(s.amount, currency, locale),
            detail: `${formatMoney(s.amount, currency, locale)}, ${t('reports.dealCount', { count: s.count })}`,
          }))}
        />
        {created > 0 ? (
          <Bars
            title={t('reports.conversion')}
            hint={t('reports.conversionHint', { count: conversionDays })}
            bars={report.conversion.map((s) => ({
              key: s.id ?? 'won',
              label: s.name ?? t('reports.won'),
              share: s.count / s.total,
              value: percent(s.count / s.total, locale),
              detail: t('reports.dealCount', { count: s.count }),
            }))}
          />
        ) : (
          <section className={card}>
            <h2 className="font-semibold">{t('reports.conversion')}</h2>
            <p className="mt-2 text-sm text-muted">{t('reports.noDeals')}</p>
          </section>
        )}
      </div>

      <section className={cn(card, 'mt-4')}>
        <h2 className="font-semibold">
          {t('reports.stale')}
          {stale.total > 0 && (
            <span className="ml-2 rounded-full bg-warning-soft px-2 text-xs font-medium text-warning">
              {stale.total.toLocaleString(locale)}
            </span>
          )}
        </h2>
        <p className="text-xs text-muted">{t('reports.staleHint', { count: staleDealDays })}</p>
        {stale.total === 0 ? (
          <p className="mt-2 text-sm text-muted">{t('reports.staleNone')}</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {stale.items.map((deal) => (
              <li key={deal.id}>
                <button
                  type="button"
                  onClick={() => void openRecord({ dealId: deal.id })}
                  className="flex min-h-12 w-full items-center gap-3 rounded-lg py-2 text-left text-sm hover:bg-accent-soft"
                >
                  <TriangleAlert size={16} aria-hidden className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{deal.title}</span>
                    <span className="block truncate text-xs text-muted">
                      {[deal.stageName, deal.companyName].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="tabular-nums">{formatMoney(deal.amount, deal.currency, locale)}</span>
                  <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning">
                    {t('reports.days', { count: deal.days })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {stale.total > stale.items.length && (
          <p className="mt-2 text-xs text-muted">
            {t('reports.staleMore', { shown: stale.items.length, total: stale.total })}
          </p>
        )}
      </section>

      <p className="mt-3 text-xs text-muted">{t('reports.note')}</p>
    </>
  )
}
