import { type DealSort, type DealStatus, dealSorts, dealStatuses, type Locale } from '@nytka/shared/constants'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { useCallback, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cellClass, DataTable } from '../../components/DataTable.tsx'
import { ChoiceChip } from '../../components/FilterChip.tsx'
import { LoadError } from '../../components/LoadError.tsx'
import { EmptyState } from '../../components/Page.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { formatMoney } from '../../lib/money.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { trpc } from '../../lib/trpc.ts'
import { type Card, formatTotals, sumByCurrency } from './data.ts'
import { NextStep } from './NextStep.tsx'
import { StageBadge } from './StageBadge.tsx'

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, Card>()
const noRows: Card[] = []
const filters = [...dealStatuses, 'all'] as const

const columnClass: Record<string, string> = {
  title: '',
  company: 'hidden w-[16%] lg:table-cell',
  stage: 'hidden w-36 sm:table-cell',
  amount: 'w-28 text-right tabular-nums',
  owner: 'hidden w-24 2xl:table-cell',
  close: 'hidden w-28 xl:table-cell',
  next: 'hidden w-[22%] md:table-cell',
}

interface Props {
  pipelineId: string
  ownerIds: string[] | undefined
  status: DealStatus | 'all'
  sort: DealSort
  onStatus: (status: DealStatus | 'all') => void
  onSort: (sort: DealSort) => void
  onClearFilters: () => void
  onAdd: () => void
}

export function DealsTable(props: Props) {
  const { pipelineId, ownerIds, status, sort } = props
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const openRecord = useOpenRecord()
  // A new function every render, and the columns must not be: new cell functions remount every cell, losing focus.
  const open = useRef(openRecord)
  open.current = openRecord

  const list = useInfiniteQuery(
    trpc.deals.list.infiniteQueryOptions(
      { pipelineId, ownerIds, sort, status: status === 'all' ? undefined : status },
      { getNextPageParam: (page) => page.nextCursor, placeholderData: keepPreviousData },
    ),
  )
  const data = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? noRows, [list.data])

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('title', {
          header: () => t('deals.columns.title'),
          cell: ({ row: { original } }) => (
            <>
              <button
                type="button"
                data-row-open
                className="block min-h-6 max-w-full truncate text-left font-medium"
                onClick={() => void open.current({ dealId: original.id })}
              >
                {original.title}
              </button>
              <p className="truncate text-xs text-muted lg:hidden">{original.companyName}</p>
              <NextStep deal={original} className="md:hidden" />
            </>
          ),
        }),
        helper.accessor('companyName', { id: 'company', header: () => t('deals.columns.company') }),
        helper.accessor('stageName', {
          id: 'stage',
          header: () => t('deals.columns.stage'),
          cell: ({ row: { original } }) => <StageBadge deal={original} />,
        }),
        helper.accessor('amount', {
          header: () => t('deals.columns.amount'),
          cell: ({ row: { original } }) => formatMoney(original.amount, original.currency, locale),
        }),
        helper.accessor('ownerName', { id: 'owner', header: () => t('deals.columns.owner') }),
        helper.accessor('expectedCloseOn', {
          id: 'close',
          header: () => t('deals.columns.close'),
          cell: (cell) => {
            const day = cell.getValue()
            return day && new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC' })
          },
        }),
        helper.display({
          id: 'next',
          header: () => t('deals.columns.next'),
          cell: ({ row }) => <NextStep deal={row.original} />,
        }),
      ]),
    [t, locale],
  )

  const table = useTable({ features, columns, data, getRowId: (row) => row.id })
  const rows = table.getRowModel().rows
  const empty = !list.isPending && !list.isError && !list.isPlaceholderData && data.length === 0
  const { fetchNextPage } = list
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage])
  const totals = list.hasNextPage ? [] : sumByCurrency(data)

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">{t('deals.statusFilter')}</legend>
          {filters.map((value) => (
            <ChoiceChip key={value} selected={status === value} onClick={() => props.onStatus(value)}>
              {t(`deals.status.${value}`)}
            </ChoiceChip>
          ))}
        </fieldset>
        <select
          aria-label={t('deals.sort')}
          className="min-h-10 max-w-full rounded-lg border border-control bg-surface px-2 text-sm sm:ml-auto"
          value={sort}
          onChange={(event) => props.onSort(event.target.value as DealSort)}
        >
          {dealSorts.map((option) => (
            <option key={option} value={option}>
              {t(`deals.sortOptions.${option}`)}
            </option>
          ))}
        </select>
      </div>

      {list.isError && !list.data ? (
        <LoadError message={t('deals.loadFailed')} retry={t('deals.retry')} onRetry={() => void list.refetch()} />
      ) : empty && (ownerIds || status !== 'open') ? (
        <EmptyState title={t('deals.noResultsTitle')} body={t('deals.noResultsBody')}>
          <Button variant="outline" onClick={props.onClearFilters}>
            {t('deals.clearFilters')}
          </Button>
        </EmptyState>
      ) : empty ? (
        <EmptyState title={t('deals.emptyTitle')} body={t('deals.emptyBody')}>
          <Button onClick={props.onAdd}>{t('deals.addShort')}</Button>
        </EmptyState>
      ) : (
        <DataTable
          label={t('deals.tableLabel')}
          rows={rows}
          rowId={(row) => row.id}
          head={table.getHeaderGroups()[0]?.headers.map((header) => (
            <th key={header.id} scope="col" className={cn(cellClass, 'font-medium', columnClass[header.column.id])}>
              <table.FlexRender header={header} />
            </th>
          ))}
          cells={(row) =>
            row.getAllCells().map((cell) => (
              <td key={cell.id} className={cn(cellClass, 'truncate', columnClass[cell.column.id])}>
                <table.FlexRender cell={cell} />
              </td>
            ))
          }
          onOpen={(row) => void openRecord({ dealId: row.id })}
          loading={list.isPending}
          hasMore={list.hasNextPage}
          loadingMore={list.isFetching}
          moreFailed={list.isFetchNextPageError}
          onLoadMore={loadMore}
          summary={
            list.data && (
              <>
                {t(list.hasNextPage ? 'deals.shownMore' : 'deals.shown', { count: data.length })}
                {totals.length > 0 && (
                  <span className="ml-3 font-semibold text-ink">
                    {t('deals.total', { total: formatTotals(totals, locale) })}
                  </span>
                )}
              </>
            )
          }
          text={{
            shortcuts: t('deals.shortcuts'),
            loading: t('deals.loading'),
            moreFailed: t('deals.loadFailed'),
            retry: t('deals.retry'),
          }}
        />
      )}
    </>
  )
}
