import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { TRPCClientError } from '@trpc/client'
import { ChevronLeft, Ellipsis, Plus } from 'lucide-react'
import { Fragment, type Ref, type RefObject, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { Button } from '../../components/ui/button.tsx'
import { useMediaQuery } from '../../lib/media.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { NewDealDialog } from '../deals/NewDealDialog.tsx'
import { useGoogleStatus } from '../integrations/data.ts'
import type { Task } from '../tasks/data.ts'
import { TaskDialog } from '../tasks/TaskDialog.tsx'
import { Avatar } from './Avatar.tsx'
import { Composer, ReadOnly } from './Composer.tsx'
import { Context, type ContextActions } from './Context.tsx'
import { ContextSheet } from './ContextSheet.tsx'
import { type Conversation, chatName, messagesOptions, readOnlyReason, threadAddress } from './data.ts'
import { Messages } from './Messages.tsx'
import { NewContactFromChat } from './NewContactFromChat.tsx'

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

/** Reading a chat on screen marks it read; one in a background tab stays unread. */
function useMarkRead(chat: Conversation | undefined) {
  const visible = useSyncExternalStore(subscribeVisibility, () => document.visibilityState === 'visible')
  const { mutate } = useMutation(
    trpc.conversations.markRead.mutationOptions({
      // Done again the next time the chat is opened.
      meta: { leavable: true },
      onSuccess: () => queryClient.invalidateQueries(trpc.conversations.pathFilter()),
    }),
  )
  const id = chat?.id
  const unread = chat?.unread ?? 0
  useEffect(() => {
    if (id && unread > 0 && visible) mutate({ id })
  }, [id, unread, visible, mutate])
}

interface Props {
  id: string
  /** What the list already knows, to show while the chat itself loads. */
  listed: Conversation | undefined
  composer: Ref<HTMLTextAreaElement>
  /** Set when the chat was opened by keyboard: the composer then takes focus. */
  wantsComposer: RefObject<boolean>
  onBack: () => void
}

export function Chat({ id, listed, composer, wantsComposer, onBack }: Props) {
  const { t } = useTranslation()
  const query = useQuery({
    ...trpc.conversations.get.queryOptions({ id }),
    retry: (failures, error) => !(error instanceof TRPCClientError && error.data?.code === 'NOT_FOUND') && failures < 2,
  })
  const chat = query.data ?? listed
  useMarkRead(query.data)
  // The simulator has mail threads too, so it is the subject that tells.
  const email = !!chat && chat.subject !== null
  const google = useGoogleStatus(chat?.provider === 'google').data
  // The same query as the messages below: an address may only be known from them.
  const thread = useInfiniteQuery({ ...messagesOptions(id), enabled: email })

  const column = useMediaQuery('(min-width: 80rem)')
  const phone = !useMediaQuery('(min-width: 48rem)')
  const openRecord = useOpenRecord()
  const [sheet, setSheet] = useState(false)
  const [task, setTask] = useState<{ open: boolean; task?: Task }>()
  const [deal, setDeal] = useState<boolean>()
  const [creating, setCreating] = useState<boolean>()

  const linkedId = chat?.contactId ?? ''
  const contact = useQuery(trpc.contacts.get.queryOptions({ id: linkedId }, { enabled: !!linkedId })).data

  const back = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLTextAreaElement | null>(null)
  const ready = !!chat
  useEffect(() => {
    if (!ready) return
    if (wantsComposer.current) field.current?.focus()
    else if (phone) back.current?.focus()
    wantsComposer.current = false
  }, [ready, phone, wantsComposer])

  if (!chat)
    return query.isError ? (
      <div className="flex-1 p-4">
        <LoadError
          message={t(query.error.data?.code === 'NOT_FOUND' ? 'inbox.thread.gone' : 'inbox.thread.failed')}
          retry={t('inbox.thread.back')}
          onRetry={onBack}
        />
      </div>
    ) : (
      <div role="status" className="flex-1">
        <span className="sr-only">{t('inbox.thread.loading')}</span>
      </div>
    )

  const actions: ContextActions = {
    onTask: () => {
      setSheet(false)
      setTask({ open: true })
    },
    onDeal: () => {
      setSheet(false)
      setDeal(true)
    },
    onEditTask: (edited) => {
      setSheet(false)
      setTask({ open: true, task: edited })
    },
    onCreateContact: () => {
      setSheet(false)
      setCreating(true)
    },
  }
  const name = chatName(chat)
  const address = email
    ? threadAddress(chat, thread.data?.pages.flatMap((page) => page.items) ?? [])
    : chat.username && `@${chat.username}`
  const via = [t(`inbox.provider.${chat.provider}`), address].filter(Boolean).join(' · ')
  const blocked = readOnlyReason(chat, google)

  return (
    <>
      <section aria-label={name} className="flex min-w-0 flex-1 flex-col">
        <header className="@container flex flex-wrap items-center gap-2 border-b border-line bg-surface px-2 py-2 md:px-4 md:py-3">
          <Button
            ref={back}
            variant="ghost"
            size="icon"
            className="shrink-0 md:hidden"
            aria-label={t('inbox.thread.back')}
            onClick={onBack}
          >
            <ChevronLeft size={20} aria-hidden />
          </Button>
          {/* Left out of the narrowest header, where the address needs the width. */}
          <Avatar name={name} className="hidden @3xs:flex" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">
              {chat.contactId ? (
                <button
                  type="button"
                  className="min-h-6 max-w-full truncate hover:underline"
                  onClick={() => void openRecord({ contactId: chat.contactId as string })}
                >
                  {name}
                </button>
              ) : (
                name
              )}
            </h2>
            {/* An address is read in full; a chat's handle is short enough to cut. */}
            <p className={email ? 'text-xs text-muted [overflow-wrap:anywhere]' : 'truncate text-xs text-muted'}>
              {/* Where there is not room for all of it, an address breaks after the @ before anywhere else. */}
              {via.split('@').map((part, i) => (
                <Fragment key={part}>
                  {i > 0 && (
                    <>
                      @<wbr />
                    </>
                  )}
                  {part}
                </Fragment>
              ))}
            </p>
            {email && (
              <p className="text-sm break-words [overflow-wrap:anywhere]">
                {chat.subject || t('inbox.email.noSubject')}
              </p>
            )}
          </div>
          {/* On a row of their own unless the header has room left for the name and the address. */}
          {chat.contactId && (
            <div className="order-last hidden basis-full gap-2 pl-10 lg:flex @xl:order-none @xl:basis-auto @xl:pl-0">
              <Button variant="outline" onClick={actions.onTask}>
                <Plus size={16} aria-hidden />
                {t('inbox.context.task')}
              </Button>
              <Button variant="outline" onClick={actions.onDeal}>
                <Plus size={16} aria-hidden />
                {t('inbox.context.deal')}
              </Button>
            </div>
          )}
          {!column && (
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0"
              aria-label={t('inbox.thread.details')}
              aria-haspopup="dialog"
              onClick={() => setSheet(true)}
            >
              <Ellipsis size={20} aria-hidden />
            </Button>
          )}
        </header>
        {!column && !chat.contactId && (
          <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-1 text-sm">
            <span className="text-muted">{t('inbox.composer.unknown')}</span>
            <Button variant="link" size="sm" className="px-0" aria-haspopup="dialog" onClick={() => setSheet(true)}>
              {t('inbox.composer.add')}
            </Button>
          </div>
        )}
        <Messages conversationId={id} name={name} email={email} connected={!blocked} />
        {!blocked && query.data?.reply && (
          <p className="mx-3 mb-1 text-xs text-muted [overflow-wrap:anywhere] md:mx-4">
            {t('inbox.email.replyTo', { to: query.data.reply.to.join(', ') })}
            {query.data.reply.insteadOf && (
              <span className="block text-warning">
                {t('inbox.email.replyElsewhere', { from: query.data.reply.insteadOf })}
              </span>
            )}
          </p>
        )}
        {!blocked ? (
          <Composer
            ref={(element) => {
              field.current = element
              if (typeof composer === 'function') composer(element)
              else if (composer) composer.current = element
            }}
            conversationId={id}
            provider={chat.provider}
            email={email}
          />
        ) : (
          <ReadOnly reason={blocked} />
        )}
      </section>

      {column ? (
        <aside
          aria-label={t('inbox.context.title')}
          className="w-72 shrink-0 overflow-y-auto border-l border-line bg-surface p-4"
        >
          <Context chat={chat} actions={actions} />
        </aside>
      ) : (
        <ContextSheet open={sheet} onOpenChange={setSheet}>
          <Context chat={chat} actions={actions} withButtons />
        </ContextSheet>
      )}

      {task && (
        <TaskDialog
          open={task.open}
          onOpenChange={(open) => setTask((now) => now && { ...now, open })}
          task={task.task}
          preset={chat.contactId ? { link: { contactId: chat.contactId } } : undefined}
        />
      )}
      {deal !== undefined && contact && (
        <NewDealDialog
          open={deal}
          onOpenChange={setDeal}
          contact={{ id: contact.id, name: contact.name }}
          company={
            contact.companyId && contact.companyName ? { id: contact.companyId, name: contact.companyName } : undefined
          }
        />
      )}
      {creating !== undefined && <NewContactFromChat open={creating} onOpenChange={setCreating} chat={chat} />}
    </>
  )
}
