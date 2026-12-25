import type { Locale } from '@nytka/shared/constants'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { ArrowDown, Check, Clock, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { LoadError } from '../../components/LoadError.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { useNow } from './ConversationList.tsx'
import { type Message, messagesOptions } from './data.ts'
import { messageTime } from './format.ts'
import { discard, resend, type Unsent, useUnsentOf } from './outbox.ts'

interface Props {
  conversationId: string
  /** Who the other side is, for screen readers. */
  name: string
  email: boolean
  connected: boolean
}

const knownErrors = ['BLOCKED', 'INVALID_TOKEN', 'UNAVAILABLE', 'DISCONNECTED', 'NETWORK'] as const
const errorCode = (value: string | null) => knownErrors.find((code) => code === value) ?? 'UNAVAILABLE'

/** Oldest at the top. Stays at the bottom as messages arrive, unless the reader has scrolled up. */
export function Messages({ conversationId, name, email, connected }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const now = useNow()
  const query = useInfiniteQuery(messagesOptions(conversationId))
  const messages = useMemo(() => query.data?.pages.flatMap((page) => page.items).reverse() ?? [], [query.data])
  const unsent = useUnsentOf(conversationId)
  // Matched by key too, for one the server saved although its answer never came.
  const saved = (item: Unsent) => messages.some((m) => m.id === item.id || m.clientKey === item.key)
  const waiting = unsent.filter((item) => !saved(item))

  // Once a message is among the chat's own, the copy kept here has done its job.
  useEffect(() => {
    const arrived = unsent
      .filter((item) => messages.some((m) => m.id === item.id || m.clientKey === item.key))
      .map((item) => item.key)
    if (arrived.length) discard(arrived)
  }, [unsent, messages])

  const retry = useMutation(
    trpc.conversations.retry.mutationOptions({
      onMutate({ id }) {
        const key = messagesOptions(conversationId).queryKey
        queryClient.setQueryData(key, (data) =>
          data
            ? {
                ...data,
                pages: data.pages.map((page) => ({
                  ...page,
                  items: page.items.map((m) => (m.id === id ? { ...m, status: 'pending' as const, error: null } : m)),
                })),
              }
            : data,
        )
      },
      onError(error) {
        const code = error.message === 'DISCONNECTED' ? 'DISCONNECTED' : 'NETWORK'
        toast.error(t(`${email ? 'inbox.emailError' : 'inbox.error'}.${code}`))
      },
      onSettled: () => queryClient.invalidateQueries(trpc.conversations.pathFilter()),
    }),
  )

  const box = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const before = useRef({ loaded: false, first: '', newest: '', height: 0, waiting: 0 })
  const [newBelow, setNewBelow] = useState(false)
  const first = messages[0]?.id ?? ''
  const newest = messages.at(-1)?.id ?? ''

  const toBottom = () => {
    const element = box.current
    if (element) element.scrollTop = element.scrollHeight
    atBottom.current = true
    setNewBelow(false)
  }

  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const last = before.current
    // Whoever sends wants to see it go.
    if (waiting.length > last.waiting) atBottom.current = true
    if (atBottom.current) element.scrollTop = element.scrollHeight
    else if (last.first && first !== last.first) element.scrollTop += element.scrollHeight - last.height
    // Whatever follows what was newest has just arrived; older pages only ever add above it.
    const added = messages.slice(messages.findIndex((m) => m.id === last.newest) + 1)
    if (!atBottom.current && last.loaded && added.some((m) => m.direction === 'in')) setNewBelow(true)
    before.current = { loaded: !!query.data, first, newest, height: element.scrollHeight, waiting: waiting.length }
  })

  // A growing composer or an on-screen keyboard makes the box shorter.
  const ready = !!query.data
  useEffect(() => {
    const element = box.current
    if (!element || !ready) return
    const observer = new ResizeObserver(() => {
      if (atBottom.current) element.scrollTop = element.scrollHeight
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ready])

  if (query.isError && !query.data)
    return (
      <div className="flex-1 p-4">
        <LoadError message={t('inbox.thread.failed')} retry={t('inbox.retry')} onRetry={() => void query.refetch()} />
      </div>
    )
  if (!query.data)
    return (
      <div role="status" className="flex flex-1 flex-col justify-end gap-3 p-4">
        <span className="sr-only">{t('inbox.thread.loading')}</span>
        {['w-2/3', 'w-1/2 self-end', 'w-3/5'].map((size) => (
          <div key={size} className={cn('h-14 rounded-xl bg-line motion-safe:animate-pulse', size)} />
        ))}
      </div>
    )

  const older = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage()
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* biome-ignore lint/a11y/useSemanticElements: a named, focusable area, so that the keyboard can scroll it */}
      <div
        ref={box}
        role="group"
        aria-label={t('inbox.thread.label')}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area needs to be reachable
        tabIndex={0}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3 md:p-4 [overflow-anchor:none]"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
          atBottom.current = scrollHeight - scrollTop - clientHeight < 60
          if (atBottom.current) setNewBelow(false)
          if (scrollTop < 150 && !query.isFetchNextPageError) older()
        }}
      >
        <div className="mt-auto flex flex-col gap-3">
          {query.hasNextPage && (
            <Button
              variant="ghost"
              size="sm"
              className="self-center"
              disabled={query.isFetchingNextPage}
              onClick={older}
            >
              {t('inbox.thread.older')}
            </Button>
          )}
          <ol className="flex flex-col gap-3">
            {messages.map((message) => (
              <Bubble
                key={message.id}
                out={message.direction === 'out'}
                name={name}
                email={email}
                addresses={
                  email
                    ? [
                        message.direction === 'in'
                          ? message.fromAddress && t('inbox.email.from', { address: message.fromAddress })
                          : message.toAddresses?.length &&
                            t('inbox.email.to', { address: message.toAddresses.join(', ') }),
                        message.ccAddresses?.length && t('inbox.email.cc', { address: message.ccAddresses.join(', ') }),
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : ''
                }
                kind={message.kind}
                body={message.body}
                status={message.status}
                error={message.status === 'failed' ? errorCode(message.error) : undefined}
                meta={[messageTime(message.sentAt, locale, now), message.authorName].filter(Boolean).join(' · ')}
                onRetry={connected ? () => retry.mutate({ id: message.id }) : undefined}
              />
            ))}
            {waiting.map((item) => (
              <Bubble
                key={item.key}
                out
                name={name}
                email={email}
                addresses=""
                kind="text"
                body={item.text}
                status={item.error ? 'failed' : 'pending'}
                error={item.error}
                meta={messageTime(item.at, locale, now)}
                onRetry={connected ? () => resend(item.key) : undefined}
                onDiscard={item.error ? () => discard([item.key]) : undefined}
              />
            ))}
          </ol>
        </div>
      </div>
      {newBelow && (
        <Button
          variant="outline"
          size="sm"
          className="absolute bottom-2 left-1/2 -translate-x-1/2 shadow-md"
          onClick={toBottom}
        >
          <ArrowDown size={14} aria-hidden />
          {t('inbox.thread.newBelow')}
        </Button>
      )}
    </div>
  )
}

interface BubbleProps {
  out: boolean
  name: string
  email: boolean
  /** Who an email was from or to. */
  addresses: string
  kind: Message['kind']
  body: string
  status: string
  error: (typeof knownErrors)[number] | undefined
  meta: ReactNode
  onRetry?: () => void
  onDiscard?: () => void
}

function Bubble({ out, name, email, addresses, kind, body, status, error, meta, onRetry, onDiscard }: BubbleProps) {
  const { t } = useTranslation()
  const sending = status === 'pending' || status === 'sending'
  return (
    <li data-status={status} className={cn('flex flex-col gap-1', out ? 'items-end' : 'items-start')}>
      <div
        className={cn(
          'rounded-xl px-3.5 py-2',
          // Letters are long: they get more of the width.
          email ? 'max-w-full md:max-w-[90%]' : 'max-w-[85%] md:max-w-[75%]',
          out ? 'bg-accent-soft' : 'border border-line bg-surface',
        )}
      >
        <span className="sr-only">{out ? t('inbox.thread.you') : t('inbox.thread.from', { name })} </span>
        {addresses && <p className="mb-1 text-xs text-muted [overflow-wrap:anywhere]">{addresses}</p>}
        <p className="text-sm break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
          {kind !== 'text' && <span className="font-medium">[{t(`inbox.kind.${kind}`)}] </span>}
          {body}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
          <span>{error ? t('inbox.status.failed') : meta}</span>
          {out && sending && (
            <span className="flex items-center gap-1">
              <Clock size={12} aria-hidden />
              {t('inbox.status.sending')}
            </span>
          )}
          {out && status === 'sent' && (
            <span>
              <Check size={12} aria-hidden />
              <span className="sr-only">{t('inbox.status.sent')}</span>
            </span>
          )}
        </p>
      </div>
      {error && (
        <div role="alert" className="flex max-w-full flex-wrap items-center justify-end gap-2">
          <span className="flex items-start gap-1.5 text-xs text-danger">
            <TriangleAlert size={14} aria-hidden className="mt-px shrink-0" />
            {t(`${email ? 'inbox.emailError' : 'inbox.error'}.${error}`)}
          </span>
          {onRetry && (
            <Button variant="outline" size="sm" onClick={onRetry}>
              {t('inbox.status.retry')}
            </Button>
          )}
          {onDiscard && (
            <Button variant="ghost" size="sm" onClick={onDiscard}>
              {t('inbox.status.discard')}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}
