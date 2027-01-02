import type { Locale } from '@nytka/shared/constants'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { trpc } from '../../lib/trpc.ts'

/** Today's chats by time, older ones by date. */
function when(value: string | Date, locale: Locale) {
  const date = new Date(value)
  const today = date.toDateString() === new Date().toDateString()
  return new Intl.DateTimeFormat(
    locale,
    today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' },
  ).format(date)
}

export function Chats({ current, onChoose }: { current: string | null; onChoose: (id: string) => void }) {
  const { t, i18n } = useTranslation()
  const query = useInfiniteQuery(
    trpc.assistant.chats.infiniteQueryOptions({}, { getNextPageParam: (page) => page.nextCursor }),
  )
  const chats = query.data?.pages.flatMap((page) => page.items) ?? []

  if (query.isError && !query.data) {
    return (
      <div className="p-4">
        <LoadError message={t('assistant.loadFailed')} retry={t('app.retry')} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      {query.isPending && <p className="p-2 text-sm text-muted">{t('app.loading')}</p>}
      {query.data && chats.length === 0 && <p className="p-2 text-sm text-muted">{t('assistant.noChats')}</p>}
      <ul className="flex flex-col gap-1">
        {chats.map((chat) => (
          <li key={chat.id}>
            <button
              type="button"
              aria-current={chat.id === current || undefined}
              className={cn(
                'flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-accent-soft',
                chat.id === current && 'bg-accent-soft font-medium',
              )}
              onClick={() => onChoose(chat.id)}
            >
              <span className="min-w-0 flex-1 truncate">{chat.title}</span>
              <span className="shrink-0 text-xs text-muted">{when(chat.updatedAt, i18n.language as Locale)}</span>
            </button>
          </li>
        ))}
      </ul>
      {query.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('assistant.more')}
        </Button>
      )}
    </div>
  )
}
