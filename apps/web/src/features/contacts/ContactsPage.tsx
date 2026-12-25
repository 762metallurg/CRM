import { type ContactSort, contactSorts, type Locale } from '@nytka/shared/constants'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import {
  createColumnHelper,
  type RowSelectionState,
  rowSelectionFeature,
  tableFeatures,
  useTable,
} from '@tanstack/react-table'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { Plus, X } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cellClass, DataTable } from '../../components/DataTable.tsx'
import { LoadError } from '../../components/LoadError.tsx'
import { EmptyState, PageTitle } from '../../components/Page.tsx'
import { SearchBox } from '../../components/SearchBox.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { formatWhen } from '../../lib/format.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'
import { ExportButton } from '../export/ExportButton.tsx'
import { ImportButton } from '../import/ImportButton.tsx'
import { BulkBar } from './BulkBar.tsx'
import { NewContactDialog } from './NewContactDialog.tsx'

type Contact = inferOutput<typeof trpc.contacts.list>['items'][number]

const route = getRouteApi('/_app/contacts')
const features = tableFeatures({ rowSelectionFeature })
const helper = createColumnHelper<typeof features, Contact>()
const noRows: Contact[] = []
const activePeriods = [7, 30, 90]

/** Which columns fit at which width; below `lg` company and phone move under the name. */
const columnClass: Record<string, string> = {
  select: 'w-12',
  name: '',
  company: 'hidden w-[18%] lg:table-cell',
  phone: 'hidden w-44 lg:table-cell',
  email: 'hidden w-[20%] xl:table-cell',
  owner: 'hidden w-28 xl:table-cell',
  activity: 'w-24 max-sm:text-xs max-sm:whitespace-normal sm:w-28',
}

/** A 24px target around the small box (WCAG 2.5.8). */
const checkboxLabel = 'flex size-6 items-center justify-center'

export function ContactsPage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  useDocumentTitle(t('nav.contacts'))
  const openRecord = useOpenRecord()
  // A new function every render, and the columns must not be: new cell functions remount every cell, losing focus.
  const open = useRef(openRecord)
  open.current = openRecord
  const navigate = route.useNavigate()
  const { q, sort = 'name', owner, active } = route.useSearch()
  const searchBox = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)
  // Set when creating what a search did not find.
  const [suggestedName, setSuggestedName] = useState<string>()
  const add = (name?: string) => {
    setSuggestedName(name)
    setAdding(true)
  }

  const setSearch = (changes: { q?: string; sort?: ContactSort; owner?: string; active?: number }) =>
    void navigate({ search: (previous) => ({ ...previous, ...changes }), replace: true, resetScroll: false })

  const filters = { q, ownerIds: owner ? [owner] : undefined, activeWithinDays: active }
  const list = useInfiniteQuery(
    trpc.contacts.list.infiniteQueryOptions(
      { ...filters, sort },
      { getNextPageParam: (page) => page.nextCursor, placeholderData: keepPreviousData },
    ),
  )
  const count = useQuery(trpc.contacts.count.queryOptions(filters, { placeholderData: keepPreviousData }))
  const members = useQuery(trpc.identity.members.queryOptions()).data ?? []

  const data = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? noRows, [list.data])

  // A selection belongs to what was on screen: changing the filters drops it.
  const view = JSON.stringify([q, sort, owner, active])
  const [selection, setSelection] = useState<{ view: string; rows: RowSelectionState }>({ view, rows: {} })
  // Reset during render, not just hidden: going back to the earlier filters must not bring it back.
  if (selection.view !== view) setSelection({ view, rows: {} })
  const rowSelection = selection.view === view ? selection.rows : {}
  const clearSelection = () => setSelection({ view, rows: {} })

  const columns = useMemo(
    () =>
      helper.columns([
        helper.display({
          id: 'select',
          header: ({ table }) => (
            <label className={checkboxLabel}>
              <input
                type="checkbox"
                className="size-4 accent-accent"
                aria-label={t('contacts.selectAll')}
                checked={table.getIsAllRowsSelected()}
                ref={(box) => {
                  if (box) box.indeterminate = table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected()
                }}
                onChange={table.getToggleAllRowsSelectedHandler()}
              />
            </label>
          ),
          cell: ({ row }) => (
            <label className={checkboxLabel}>
              <input
                type="checkbox"
                className="size-4 accent-accent"
                aria-label={t('contacts.selectOne', { name: row.original.name })}
                checked={row.getIsSelected()}
                // Handles shift-click ranges itself.
                onChange={row.getToggleSelectedHandler()}
              />
            </label>
          ),
        }),
        helper.accessor('name', {
          header: () => t('contacts.columns.name'),
          cell: ({ row: { original } }) => (
            <>
              <button
                type="button"
                data-row-open
                className="block min-h-6 max-w-full truncate text-left font-medium"
                onClick={() => void open.current({ contactId: original.id })}
              >
                {original.name}
              </button>
              {(original.companyName || original.phone) && (
                <p className="truncate text-xs text-muted lg:hidden">
                  {[original.companyName, original.phone].filter(Boolean).join(' · ')}
                </p>
              )}
            </>
          ),
        }),
        helper.accessor('companyName', { id: 'company', header: () => t('contacts.columns.company') }),
        helper.accessor('phone', { header: () => t('contacts.columns.phone') }),
        helper.accessor('email', {
          header: () => t('contacts.columns.email'),
          cell: (cell) => <span className="text-muted">{cell.getValue()}</span>,
        }),
        helper.accessor('ownerName', { id: 'owner', header: () => t('contacts.columns.owner') }),
        helper.accessor('lastActivityAt', {
          id: 'activity',
          header: () => t('contacts.columns.activity'),
          cell: (cell) => <span className="text-muted">{formatWhen(cell.getValue(), locale)}</span>,
        }),
      ]),
    [t, locale],
  )

  const table = useTable({
    features,
    columns,
    data,
    getRowId: (row) => row.id,
    state: { rowSelection },
    onRowSelectionChange: (updater) =>
      setSelection((current) => ({
        view,
        rows: typeof updater === 'function' ? updater(current.rows) : updater,
      })),
  })

  const rows = table.getRowModel().rows
  const selected = data.filter((contact) => rowSelection[contact.id])
  const filtered = !!(q || owner || active)
  const empty = !list.isPending && !list.isError && !list.isPlaceholderData && data.length === 0
  const { fetchNextPage } = list
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage])

  const chip = 'min-h-9 max-w-full rounded-lg border border-control bg-surface px-2 text-sm'
  const periods = active && !activePeriods.includes(active) ? [...activePeriods, active] : activePeriods

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{t('nav.contacts')}</PageTitle>
        <div className="flex flex-wrap items-center gap-2">
          <ImportButton />
          <ExportButton />
          <Button onClick={() => add()}>
            <Plus size={16} aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('contacts.add')}</span>
          </Button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <SearchBox
          ref={searchBox}
          label={t('contacts.search')}
          value={q ?? ''}
          onChange={(value) => setSearch({ q: value || undefined })}
        />
        <span className="flex max-w-full items-center">
          <select
            aria-label={t('contacts.ownerFilter')}
            className={chip}
            value={owner ?? ''}
            onChange={(event) => setSearch({ owner: event.target.value || undefined })}
          >
            <option value="">{t('contacts.allOwners')}</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {t('contacts.ownerIs', { name: member.name })}
              </option>
            ))}
          </select>
          {owner && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('contacts.clearOwner')}
              onClick={() => setSearch({ owner: undefined })}
            >
              <X size={16} aria-hidden />
            </Button>
          )}
        </span>
        <span className="flex max-w-full items-center">
          <select
            aria-label={t('contacts.activeFilter')}
            className={chip}
            value={active ?? ''}
            onChange={(event) => setSearch({ active: Number(event.target.value) || undefined })}
          >
            <option value="">{t('contacts.anyActivity')}</option>
            {periods.map((days) => (
              <option key={days} value={days}>
                {t('contacts.activeDays', { count: days })}
              </option>
            ))}
          </select>
          {active && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('contacts.clearActive')}
              onClick={() => setSearch({ active: undefined })}
            >
              <X size={16} aria-hidden />
            </Button>
          )}
        </span>
        <select
          aria-label={t('contacts.sort')}
          className={cn(chip, 'sm:ml-auto')}
          value={sort}
          onChange={(event) => setSearch({ sort: contactSorts.find((s) => s === event.target.value) })}
        >
          {contactSorts.map((option) => (
            <option key={option} value={option}>
              {t(`contacts.sortOptions.${option}`)}
            </option>
          ))}
        </select>
      </div>

      {list.isError && !list.data ? (
        <LoadError message={t('contacts.loadFailed')} retry={t('contacts.retry')} onRetry={() => void list.refetch()} />
      ) : empty && filtered ? (
        <EmptyState title={t('contacts.noResultsTitle')} body={t('contacts.noResultsBody')}>
          <Button
            variant="outline"
            onClick={() => {
              setSearch({ q: undefined, owner: undefined, active: undefined })
              searchBox.current?.focus()
            }}
          >
            {t('contacts.clearFilters')}
          </Button>
          {q && <Button onClick={() => add(q)}>{t('contacts.createNamed', { name: q })}</Button>}
        </EmptyState>
      ) : empty ? (
        <EmptyState title={t('contacts.emptyTitle')} body={t('contacts.emptyBody')}>
          <Button onClick={() => add()}>
            <Plus size={16} aria-hidden />
            {t('contacts.add')}
          </Button>
        </EmptyState>
      ) : (
        <DataTable
          label={t('contacts.table')}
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
          isSelected={(row) => !!rowSelection[row.id]}
          onOpen={(row) => void openRecord({ contactId: row.id })}
          loading={list.isPending}
          hasMore={list.hasNextPage}
          loadingMore={list.isFetching}
          moreFailed={list.isFetchNextPageError}
          onLoadMore={loadMore}
          toolbar={
            selected.length > 0 && (
              <BulkBar
                selected={selected}
                members={members}
                onClear={clearSelection}
                onDone={() => {
                  clearSelection()
                  // The bar the focus was in is gone.
                  searchBox.current?.focus()
                }}
              />
            )
          }
          summary={
            count.data === undefined
              ? null
              : t('contacts.total', { count: count.data, shown: data.length.toLocaleString(locale) })
          }
          text={{
            shortcuts: t('contacts.shortcuts'),
            loading: t('contacts.loading'),
            moreFailed: t('contacts.loadFailed'),
            retry: t('contacts.retry'),
          }}
        />
      )}
      <NewContactDialog open={adding} onOpenChange={setAdding} suggestedName={suggestedName} />
    </>
  )
}
