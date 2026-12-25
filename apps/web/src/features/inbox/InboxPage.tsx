import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { type MouseEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChoiceChip } from '../../components/FilterChip.tsx'
import { LoadError } from '../../components/LoadError.tsx'
import { useListKeys } from '../../components/list-keys.ts'
import { useMediaQuery } from '../../lib/media.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'
import { Chat } from './Chat.tsx'
import { ConversationList } from './ConversationList.tsx'
import { type Conversation, chatName, type Filter, listOptions } from './data.ts'

const route = getRouteApi('/_app/inbox')

/** Says each newly arrived message once, for those who cannot see it appear. */
function useAnnouncement(chats: Conversation[], loaded: boolean) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const seen = useRef<string>(undefined)
  const newest = chats[0]
  useEffect(() => {
    if (!loaded) return
    const before = seen.current
    // What was there when the inbox opened is not news.
    seen.current ??= newest?.lastMessageAt ?? ''
    if (before === undefined || !newest || newest.lastMessageAt <= before) return
    seen.current = newest.lastMessageAt
    if (newest.lastDirection !== 'in') return
    const preview = newest.preview || t(`inbox.kind.${newest.previewKind as 'photo'}`)
    setText(t('inbox.announce', { name: chatName(newest), text: preview }))
  }, [loaded, newest, t])
  return text
}

export default function InboxPage() {
  const { t } = useTranslation()
  useDocumentTitle(t('nav.inbox'))
  const { filter = 'all', chat: selected } = route.useSearch()
  const navigate = route.useNavigate()
  const phone = !useMediaQuery('(min-width: 48rem)')

  const list = useInfiniteQuery(listOptions(filter))
  const chats = list.data?.pages.flatMap((page) => page.items) ?? []
  const unanswered = useQuery(trpc.conversations.counts.queryOptions()).data?.unanswered
  const announcement = useAnnouncement(chats, !!list.data)

  const rows = useRef<HTMLUListElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const wantsComposer = useRef(false)

  const row = (id: string) => rows.current?.querySelector<HTMLElement>(`[data-chat="${id}"]`)

  useListKeys((step) => {
    const links = [...(rows.current?.querySelectorAll<HTMLElement>('[data-chat]') ?? [])]
    if (!links.length) return
    let current = links.indexOf(document.activeElement as HTMLElement)
    if (current < 0) current = links.findIndex((link) => link.dataset.chat === selected)
    links[Math.max(0, Math.min(links.length - 1, current + step))]?.focus()
  })

  // Where focus goes once the chat has closed and the list is on screen again.
  const returnTo = useRef<string>(undefined)
  useEffect(() => {
    if (selected || !returnTo.current) return
    ;(row(returnTo.current) ?? document.getElementById('content'))?.focus()
    returnTo.current = undefined
  })

  const close = () => {
    returnTo.current = selected
    void navigate({ search: (previous) => ({ ...previous, chat: undefined }), replace: true })
  }

  const latestClose = useRef(close)
  latestClose.current = close
  useEffect(() => {
    if (!selected) return
    function onKeyDown(event: KeyboardEvent) {
      // A dialog or menu takes Esc for itself.
      if (event.key !== 'Escape' || event.defaultPrevented) return
      // In a search field it dismisses the matches, not the chat.
      if (event.target instanceof HTMLInputElement) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
      latestClose.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [selected])

  // Enter on a row is a click with no pointer behind it.
  function open(id: string, event: MouseEvent) {
    if (event.detail !== 0) return
    if (id === selected) composer.current?.focus()
    else wantsComposer.current = true
  }

  const filters: [Filter, string][] = [
    ['all', t('inbox.filters.all')],
    ['unanswered', [t('inbox.filters.unanswered'), unanswered || null].filter(Boolean).join(' ')],
    ['telegram', t('inbox.filters.telegram')],
    ['email', t('inbox.filters.email')],
  ]

  return (
    <div className="flex h-full min-h-0">
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {phone && selected ? (
        <h1 className="sr-only">{t('nav.inbox')}</h1>
      ) : (
        <div className="flex w-full min-w-0 flex-col border-line bg-surface max-md:bg-canvas md:w-72 md:shrink-0 md:border-r xl:w-80">
          <div className="flex flex-col gap-3 p-4 pb-3">
            <h1 className="text-xl font-semibold tracking-tight">{t('nav.inbox')}</h1>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="sr-only">{t('inbox.filters.label')}</legend>
              {filters.map(([value, label]) => (
                <ChoiceChip
                  key={value}
                  selected={filter === value}
                  onClick={() =>
                    void navigate({
                      search: (previous) => ({ ...previous, filter: value === 'all' ? undefined : value }),
                      replace: true,
                    })
                  }
                >
                  {label}
                </ChoiceChip>
              ))}
            </fieldset>
          </div>
          {list.isError && !list.data ? (
            <div className="px-3">
              <LoadError
                message={t('inbox.list.failed')}
                retry={t('inbox.retry')}
                onRetry={() => void list.refetch()}
              />
            </div>
          ) : !list.data ? (
            <div role="status" className="flex flex-col gap-2 px-3">
              <span className="sr-only">{t('inbox.list.loading')}</span>
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="h-14 rounded-lg bg-line motion-safe:animate-pulse" />
              ))}
            </div>
          ) : chats.length === 0 ? (
            <Empty filter={filter} />
          ) : (
            <ConversationList
              ref={rows}
              chats={chats}
              selected={selected}
              onOpen={open}
              hasMore={list.hasNextPage}
              loadingMore={list.isFetchingNextPage}
              onMore={() => void list.fetchNextPage()}
            />
          )}
        </div>
      )}
      {selected ? (
        <Chat
          key={selected}
          id={selected}
          listed={chats.find((c) => c.id === selected)}
          composer={composer}
          wantsComposer={wantsComposer}
          onBack={close}
        />
      ) : (
        !phone && (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <h2 className="font-medium">{t('inbox.empty.pickTitle')}</h2>
            <p className="mt-1 max-w-xs text-sm text-muted">{t('inbox.empty.pickBody')}</p>
          </div>
        )
      )}
    </div>
  )
}

/** An empty list offers the next step: connect an account, or wait for the first message. */
function Empty({ filter }: { filter: Filter }) {
  const { t } = useTranslation()
  const accounts = useQuery(trpc.integrations.list.queryOptions()).data
  const none = accounts !== undefined && accounts.length === 0
  const noGoogle = accounts !== undefined && !accounts.some((account) => account.provider === 'google')
  const kind =
    filter === 'unanswered'
      ? 'answered'
      : filter === 'email'
        ? noGoogle
          ? 'connectEmail'
          : 'email'
        : filter === 'telegram'
          ? 'telegram'
          : none
            ? 'connect'
            : 'all'
  const connect = kind === 'connect' || kind === 'connectEmail'
  return (
    <div className="mx-3 rounded-xl border border-dashed border-line p-6 text-center">
      <h2 className="font-medium">{t(`inbox.empty.${kind}.title`)}</h2>
      <p className="mt-1 text-sm text-muted">{t(`inbox.empty.${kind}.body`)}</p>
      {connect && (
        <Link
          to="/settings"
          search={{ section: 'integrations' }}
          className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-ink hover:opacity-90"
        >
          {t('inbox.empty.connectLink')}
        </Link>
      )}
    </div>
  )
}
