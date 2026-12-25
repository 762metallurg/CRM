import { keepPreviousData, useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { cellClass, DataTable } from '../../components/DataTable.tsx'
import { LoadError } from '../../components/LoadError.tsx'
import { EmptyState, PageTitle } from '../../components/Page.tsx'
import { SearchBox } from '../../components/SearchBox.tsx'
import { Button } from '../../components/ui/button.tsx'
import { undoToast } from '../../components/undo-toast.ts'
import { cn } from '../../lib/cn.ts'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'
import { NewCompanyDialog } from './NewCompanyDialog.tsx'

type Company = inferOutput<typeof trpc.companies.list>['items'][number]

const route = getRouteApi('/_app/companies')
const noRows: Company[] = []

export function CompaniesPage() {
  const { t } = useTranslation()
  useDocumentTitle(t('nav.companies'))
  const openRecord = useOpenRecord()
  const navigate = route.useNavigate()
  const { q } = route.useSearch()
  const searchBox = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)
  // Set when creating what a search did not find.
  const [suggestedName, setSuggestedName] = useState<string>()
  const add = (name?: string) => {
    setSuggestedName(name)
    setAdding(true)
  }

  const setQuery = (value: string | undefined) =>
    void navigate({ search: (previous) => ({ ...previous, q: value }), replace: true, resetScroll: false })

  const list = useInfiniteQuery(
    trpc.companies.list.infiniteQueryOptions(
      { q },
      { getNextPageParam: (page) => page.nextCursor, placeholderData: keepPreviousData },
    ),
  )
  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? noRows, [list.data])
  const empty = !list.isPending && !list.isError && !list.isPlaceholderData && rows.length === 0
  const { fetchNextPage } = list
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage])

  const remove = useMutation(trpc.companies.delete.mutationOptions())
  const restore = useMutation(trpc.companies.restore.mutationOptions())

  async function deleteCompany({ id, name }: Company) {
    try {
      await remove.mutateAsync({ ids: [id] })
    } catch {
      toast.error(t('companies.actionFailed'))
      return
    }
    void invalidateRecords()
    // The button that had the focus is gone with its row.
    searchBox.current?.focus()
    undoToast(t('companies.deleted', { name }), {
      undo: t('companies.undo'),
      failed: t('companies.actionFailed'),
      run: () => restore.mutateAsync({ ids: [id] }).then(invalidateRecords),
    })
  }

  const heading = (className: string, label: string) => (
    <th scope="col" className={cn(cellClass, 'font-medium', className)}>
      {label}
    </th>
  )
  const domainCell = 'hidden w-[22%] md:table-cell'
  const ownerCell = 'hidden w-36 lg:table-cell'
  const countCell = 'hidden w-28 sm:table-cell'
  const actionCell = 'w-16'

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{t('nav.companies')}</PageTitle>
        <Button onClick={() => add()}>
          <Plus size={16} aria-hidden />
          <span className="sr-only sm:not-sr-only">{t('companies.add')}</span>
        </Button>
      </div>
      <div className="mt-4">
        <SearchBox
          ref={searchBox}
          label={t('companies.search')}
          value={q ?? ''}
          onChange={(value) => setQuery(value || undefined)}
        />
      </div>

      {list.isError && !list.data ? (
        <LoadError
          message={t('companies.loadFailed')}
          retry={t('companies.retry')}
          onRetry={() => void list.refetch()}
        />
      ) : empty && q ? (
        <EmptyState title={t('companies.noResultsTitle')} body={t('companies.noResultsBody')}>
          <Button
            variant="outline"
            onClick={() => {
              setQuery(undefined)
              searchBox.current?.focus()
            }}
          >
            {t('companies.clearSearch')}
          </Button>
          <Button onClick={() => add(q)}>{t('companies.createNamed', { name: q })}</Button>
        </EmptyState>
      ) : empty ? (
        <EmptyState title={t('companies.emptyTitle')} body={t('companies.emptyBody')}>
          <Button onClick={() => add()}>
            <Plus size={16} aria-hidden />
            {t('companies.add')}
          </Button>
        </EmptyState>
      ) : (
        <DataTable
          label={t('companies.table')}
          rows={rows}
          rowId={(company) => company.id}
          head={
            <>
              {heading('', t('companies.columns.name'))}
              {heading(domainCell, t('companies.columns.domain'))}
              {heading(countCell, t('companies.columns.contacts'))}
              {heading(ownerCell, t('companies.columns.owner'))}
              <th scope="col" className={actionCell}>
                <span className="sr-only">{t('companies.columns.actions')}</span>
              </th>
            </>
          }
          cells={(company) => (
            <>
              <td className={cellClass}>
                <button
                  type="button"
                  data-row-open
                  className="block min-h-6 max-w-full truncate text-left font-medium"
                  onClick={() => void openRecord({ companyId: company.id })}
                >
                  {company.name}
                </button>
                <p className="truncate text-xs text-muted sm:hidden">
                  {[company.domain, t('companies.contacts', { count: company.contactCount })]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </td>
              <td className={cn(cellClass, 'truncate text-muted', domainCell)}>{company.domain}</td>
              <td className={cn(cellClass, countCell)}>{company.contactCount}</td>
              <td className={cn(cellClass, 'truncate', ownerCell)}>{company.ownerName}</td>
              <td className={cn('pr-3 text-right', actionCell)}>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('companies.delete', { name: company.name })}
                  onClick={() => void deleteCompany(company)}
                >
                  <Trash2 size={16} aria-hidden />
                </Button>
              </td>
            </>
          )}
          onOpen={(company) => void openRecord({ companyId: company.id })}
          loading={list.isPending}
          hasMore={list.hasNextPage}
          loadingMore={list.isFetching}
          moreFailed={list.isFetchNextPageError}
          onLoadMore={loadMore}
          summary={
            list.isPending ? null : t(list.hasNextPage ? 'companies.shown' : 'companies.total', { count: rows.length })
          }
          text={{
            shortcuts: t('companies.shortcuts'),
            loading: t('companies.loading'),
            moreFailed: t('companies.loadFailed'),
            retry: t('companies.retry'),
          }}
        />
      )}
      <NewCompanyDialog open={adding} onOpenChange={setAdding} suggestedName={suggestedName} />
    </>
  )
}
