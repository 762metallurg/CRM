import type { Locale } from '@nytka/shared/constants'
import { Link } from '@tanstack/react-router'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { useTranslation } from 'react-i18next'
import { formatWhen } from '../../lib/format.ts'
import type { trpc } from '../../lib/trpc.ts'
import { initials } from '../tasks/format.ts'

type Chat = inferOutput<typeof trpc.conversations.list>['items'][number]

/** Chats whose last message is theirs, the newest first. */
export function Unanswered({ chats, labelledBy }: { chats: Chat[]; labelledBy: string }) {
  const { t, i18n } = useTranslation()

  return (
    <ul aria-labelledby={labelledBy}>
      {chats.map((chat) => {
        const name =
          chat.contactName ?? t('agenda.unknownSender', { name: chat.username ? `@${chat.username}` : chat.name })
        const kind = chat.previewKind && chat.previewKind !== 'text' ? t(`agenda.kind.${chat.previewKind}`) : null
        return (
          <li key={chat.id} className="border-t border-line first:border-t-0">
            <Link
              to="/inbox"
              search={{ chat: chat.id }}
              data-row-open
              className="flex items-center gap-3 rounded-lg py-2 hover:bg-accent-soft"
            >
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent"
              >
                {initials(chat.contactName ?? chat.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium break-words">{name}</span>
                <span className="block truncate text-xs text-muted">
                  {[
                    chat.provider === 'simulator' ? t('agenda.testChat') : t(`inbox.provider.${chat.provider}`),
                    kind,
                    // After a reply that failed, the preview is our own text and must not read as theirs.
                    chat.lastFailed ? t('inbox.list.notSent', { text: chat.preview }) : chat.preview,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted">
                {formatWhen(chat.lastMessageAt, i18n.language as Locale)}
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
