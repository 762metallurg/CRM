import type { Locale } from '@nytka/shared/constants'
import { Link } from '@tanstack/react-router'
import { Mail } from 'lucide-react'
import { type MouseEvent, type Ref, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { Avatar } from './Avatar.tsx'
import { type Conversation, chatName } from './data.ts'
import { listTime } from './format.ts'
import { useUnsent } from './outbox.ts'

/** Ticks once a minute, for times said relative to now. */
export function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

interface Props {
  ref: Ref<HTMLUListElement>
  chats: Conversation[]
  selected: string | undefined
  onOpen: (id: string, event: MouseEvent) => void
  hasMore: boolean
  loadingMore: boolean
  onMore: () => void
}

export function ConversationList({ ref, chats, selected, onOpen, hasMore, loadingMore, onMore }: Props) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const unsent = useUnsent()

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-2 pt-0">
      <ul ref={ref} aria-label={t('inbox.list.label')} className="flex flex-col gap-1">
        {chats.map((chat) => {
          const failed = unsent.findLast((item) => item.conversationId === chat.id && item.error)
          const kind = chat.previewKind === 'text' ? '' : `[${t(`inbox.kind.${chat.previewKind}`)}] `
          const email = chat.provider === 'google'
          // A mail thread is known by its subject, a chat by what was said last.
          const said = email ? chat.subject || t('inbox.email.noSubject') : `${kind}${chat.preview}`
          const preview = failed?.text ?? said
          const notSent = failed || chat.lastFailed
          return (
            <li key={chat.id}>
              <Link
                to="/inbox"
                search={(previous) => ({ ...previous, chat: chat.id })}
                // Switching between chats is one step back, not one for every chat looked at.
                replace={selected !== undefined}
                resetScroll={false}
                data-chat={chat.id}
                aria-current={chat.id === selected ? 'true' : undefined}
                onClick={(event) => onOpen(chat.id, event)}
                className={cn(
                  'flex items-center gap-3 rounded-lg p-3 hover:bg-accent-soft',
                  chat.id === selected && 'bg-accent-soft',
                )}
              >
                <Avatar name={chatName(chat)} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className={cn('min-w-0 flex-1 truncate text-sm', chat.unread > 0 && 'font-semibold')}>
                      {chatName(chat)}
                    </span>
                    <time dateTime={chat.lastMessageAt} className="shrink-0 text-xs text-muted">
                      {listTime(chat.lastMessageAt, i18n.language as Locale, now)}
                    </time>
                  </span>
                  <span className="flex items-center gap-2">
                    {email && (
                      <>
                        <Mail size={12} aria-hidden className="shrink-0 text-muted" />
                        <span className="sr-only">{t('inbox.email.label')}</span>
                      </>
                    )}
                    <span className={cn('min-w-0 flex-1 truncate text-xs', notSent ? 'text-danger' : 'text-muted')}>
                      {notSent ? t('inbox.list.notSent', { text: preview }) : preview}
                    </span>
                    {chat.unread > 0 && (
                      <span className="size-2 shrink-0 rounded-full bg-accent">
                        <span className="sr-only">{t('inbox.list.unread', { count: chat.unread })}</span>
                      </span>
                    )}
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
      {hasMore && (
        <Button variant="ghost" size="sm" className="mt-1 w-full" disabled={loadingMore} onClick={onMore}>
          {t('inbox.list.more')}
        </Button>
      )}
    </div>
  )
}
