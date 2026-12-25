import type { DealSort, DealStatus } from '@nytka/shared/constants'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { Plus, Settings, User } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RemovableChip } from '../../components/FilterChip.tsx'
import { LoadError } from '../../components/LoadError.tsx'
import { PageTitle } from '../../components/Page.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { useMediaQuery } from '../../lib/media.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'
import { useDealActions } from './actions.ts'
import { DealsTable } from './DealsTable.tsx'
import { type Card, usePipelines } from './data.ts'
import { LostDialog } from './LostDialog.tsx'
import type { MoveChoice } from './MoveMenu.tsx'
import { NewDealDialog } from './NewDealDialog.tsx'
import { PhoneStages } from './PhoneStages.tsx'

// Brings the drag and drop library, which a phone and the table do without.
const Board = lazy(() => import('./Board.tsx'))

const route = getRouteApi('/_app/deals')

/** A card that leaves the screen takes the focus with it: then start again from the page's content. */
const recoverFocus = () =>
  setTimeout(() => {
    if (document.activeElement === document.body) document.getElementById('content')?.focus({ preventScroll: true })
  }, 100)

export interface DealsSearch {
  view?: 'table'
  pipeline?: string
  owner?: string
  /** The stage shown on a phone. */
  stage?: string
  status?: DealStatus | 'all'
  sort?: DealSort
}

export function DealsPage() {
  const { t } = useTranslation()
  useDocumentTitle(t('nav.deals'))
  const navigate = route.useNavigate()
  const { view, pipeline: wanted, owner, stage, status = 'open', sort = 'created' } = route.useSearch()
  const phone = !useMediaQuery('(min-width: 48rem)')
  const { pipelines, failed, retry } = usePipelines()
  const pipeline = pipelines?.find((p) => p.id === wanted) ?? pipelines?.[0]
  const members = useQuery(trpc.identity.members.queryOptions()).data ?? []
  const actions = useDealActions()
  const [adding, setAdding] = useState<{ open: boolean; stageId?: string }>({ open: false })
  const [losing, setLosing] = useState<Card | null>(null)

  const setSearch = (changes: DealsSearch) =>
    void navigate({ search: (previous) => ({ ...previous, ...changes }), replace: true, resetScroll: false })

  const ownerIds = owner ? [owner] : undefined
  const board = useQuery(
    trpc.deals.board.queryOptions(
      { pipelineId: pipeline?.id ?? '', ownerIds },
      { enabled: !!pipeline && view !== 'table', placeholderData: keepPreviousData },
    ),
  )

  function choose(card: Card, choice: MoveChoice) {
    if (!('status' in choice && choice.status === 'lost')) recoverFocus()
    if ('stage' in choice) actions.move(card, choice.stage)
    else if (choice.status === 'won') actions.setStatus(card, 'won')
    else setLosing(card)
  }

  const add = (stageId?: string) => setAdding({ open: true, stageId })
  const boardProps = {
    onChoose: choose,
    onAdd: add,
    onShowAll: () => setSearch({ view: 'table' }),
  }

  const ownerName = members.find((m) => m.id === owner)?.name
  const skeleton = (
    <div role="status" className="mt-4 flex gap-4 overflow-hidden">
      <span className="sr-only">{t('deals.loading')}</span>
      {[3, 2, 2, 1].map((cards, column) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders that never reorder
        <div key={column} aria-hidden className="flex w-68 shrink-0 flex-col gap-2 motion-safe:animate-pulse">
          <div className="h-4 w-28 rounded bg-line" />
          {Array.from({ length: cards }, (_, card) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders that never reorder
            <div key={card} className="h-24 rounded-xl bg-line" />
          ))}
        </div>
      ))}
    </div>
  )

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{t('nav.deals')}</PageTitle>
        <Button onClick={() => add()} disabled={!pipeline}>
          <Plus size={16} aria-hidden />
          <span className="sr-only sm:not-sr-only">{t('deals.add')}</span>
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <select
          aria-label={t('deals.pipeline')}
          className="min-h-10 max-w-full rounded-lg border border-control bg-surface px-2 text-sm sm:min-w-52"
          value={pipeline?.id ?? ''}
          onChange={(event) => setSearch({ pipeline: event.target.value, stage: undefined })}
        >
          {pipelines?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {pipeline && (
          <Link
            to="/settings"
            search={{ section: 'pipelines', pipeline: pipeline.id }}
            aria-label={t('deals.pipelineSettings')}
            title={t('deals.pipelineSettings')}
            className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-accent-soft hover:text-ink"
          >
            <Settings size={16} aria-hidden />
          </Link>
        )}
        {owner ? (
          <RemovableChip removeLabel={t('deals.clearOwner')} onRemove={() => setSearch({ owner: undefined })}>
            {t('deals.ownerIs', { name: ownerName ?? t('record.unknown') })}
          </RemovableChip>
        ) : (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button variant="ghost">
                <User size={16} aria-hidden />
                {t('deals.ownerFilter')}
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="start"
                sideOffset={4}
                className="z-30 min-w-44 rounded-lg border border-line bg-surface p-1 text-ink shadow-lg"
              >
                {members.map((member) => (
                  <DropdownMenu.Item
                    key={member.id}
                    className="flex min-h-9 cursor-pointer items-center rounded-md px-3 text-sm outline-none data-highlighted:bg-accent-soft"
                    onSelect={() => setSearch({ owner: member.id })}
                  >
                    {member.name}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
        <fieldset className="flex gap-1 rounded-lg border border-line bg-surface p-0.5 sm:ml-auto">
          <legend className="sr-only">{t('deals.view')}</legend>
          {(['board', 'table'] as const).map((value) => {
            const selected = (view ?? 'board') === value
            return (
              <Button
                key={value}
                variant="ghost"
                size="sm"
                aria-pressed={selected}
                className={cn('min-h-9', selected && 'bg-accent-soft text-ink')}
                onClick={() => setSearch({ view: value === 'table' ? 'table' : undefined })}
              >
                {t(`deals.${value}`)}
              </Button>
            )
          })}
        </fieldset>
      </div>

      {failed ? (
        <LoadError message={t('deals.loadFailed')} retry={t('deals.retry')} onRetry={retry} />
      ) : !pipeline ? (
        skeleton
      ) : view === 'table' ? (
        <DealsTable
          pipelineId={pipeline.id}
          ownerIds={ownerIds}
          status={status}
          sort={sort}
          onStatus={(next) => setSearch({ status: next === 'open' ? undefined : next })}
          onSort={(next) => setSearch({ sort: next === 'created' ? undefined : next })}
          onClearFilters={() => setSearch({ owner: undefined, status: undefined })}
          onAdd={() => add()}
        />
      ) : board.isError && !board.data ? (
        <LoadError message={t('deals.loadFailed')} retry={t('deals.retry')} onRetry={() => void board.refetch()} />
      ) : !board.data ? (
        skeleton
      ) : (
        <>
          {board.data.stages.every((s) => s.count === 0) && (
            <p className="mt-4 text-sm text-muted">
              {owner ? t('deals.noResultsBody') : `${t('deals.emptyTitle')}. ${t('deals.emptyBody')}`}
            </p>
          )}
          {phone ? (
            <PhoneStages
              stages={board.data.stages}
              selected={stage}
              onSelect={(id) => setSearch({ stage: id })}
              {...boardProps}
            />
          ) : (
            <Suspense fallback={skeleton}>
              <Board stages={board.data.stages} {...boardProps} />
            </Suspense>
          )}
        </>
      )}

      <NewDealDialog
        open={adding.open}
        onOpenChange={(open) => setAdding((a) => ({ ...a, open }))}
        stageId={adding.stageId}
        pipelineId={pipeline?.id}
      />
      {losing && (
        <LostDialog
          onClose={() => setLosing(null)}
          onConfirm={(reason) => {
            actions.setStatus(losing, 'lost', reason)
            recoverFocus()
          }}
        />
      )}
    </>
  )
}
