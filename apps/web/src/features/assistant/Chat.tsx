// One chat: what was said, the reply being written, and the field to ask in.

import type { TimelineRecord } from '@nytka/shared'
import { maxAssistantTextLength } from '@nytka/shared/constants'
import { skipToken, useQuery } from '@tanstack/react-query'
import { Building2, Check, Kanban, LoaderCircle, SendHorizontal, Square, User } from 'lucide-react'
import { type FormEvent, type ReactNode, type Ref, useId, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { Button } from '../../components/ui/button.tsx'
import { useMediaQuery } from '../../lib/media.ts'
import { trpc } from '../../lib/trpc.ts'
import { ask } from './ask.ts'
import { setAssistant, stopReply, type Turn, useAssistant } from './store.ts'

interface Props {
  input: Ref<HTMLTextAreaElement>
  /** The record open under the panel. */
  record: TimelineRecord | undefined
  onRecord: (record: TimelineRecord) => void
}

const examples = ['overdue', 'idle', 'unanswered'] as const

export function Chat({ input, record, onRecord }: Props) {
  const { t } = useTranslation()
  const { chatId, turn } = useAssistant()
  const query = useQuery(trpc.assistant.messages.queryOptions(chatId ? { chatId } : skipToken))
  const all = (chatId && query.data) || []
  // While a turn is shown from here, its saved copy is not.
  const cut = turn
    ? turn.after === null
      ? 0
      : all.findIndex((m) => m.id === turn.after) + 1 || all.length
    : all.length
  const messages = all.slice(0, cut)
  const loading = !!chatId && query.isPending && !turn
  const failed = !!chatId && query.isError && !query.data && !turn
  const empty = !turn && !chatId
  const running = turn?.status === 'running'

  const box = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  // Follows the reply, unless the reader has scrolled up.
  useLayoutEffect(() => {
    if (box.current && atBottom.current) box.current.scrollTop = box.current.scrollHeight
  })

  return (
    <>
      {/* Focusable, so that the keyboard can scroll it. */}
      <section
        ref={box}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area needs to be reachable
        tabIndex={0}
        aria-label={t('assistant.title')}
        aria-busy={running}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
        onScroll={({ currentTarget: el }) => {
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {empty && (
          <div className="m-auto flex flex-col items-center gap-2 text-center">
            <h3 className="text-base font-semibold">{t('assistant.introTitle')}</h3>
            <p className="max-w-xs text-sm text-muted">{t('assistant.intro')}</p>
            <div className="mt-2 flex flex-col gap-2">
              {examples.map((name) => (
                <Button
                  key={name}
                  variant="outline"
                  size="sm"
                  onClick={() => void ask(t(`assistant.examples.${name}`), record)}
                >
                  {t(`assistant.examples.${name}`)}
                </Button>
              ))}
            </div>
          </div>
        )}
        {loading && <p className="text-sm text-muted">{t('app.loading')}</p>}
        {failed && (
          <LoadError message={t('assistant.loadFailed')} retry={t('app.retry')} onRetry={() => void query.refetch()} />
        )}
        {messages.map((message) =>
          message.role === 'user' ? (
            <Question key={message.id} text={message.text} />
          ) : (
            <Answer key={message.id} text={message.text} steps={message.steps}>
              {message.records.length > 0 && (
                <ul aria-label={t('assistant.records')} className="flex flex-wrap gap-2">
                  {message.records.map((mention) => (
                    <li key={Object.values(mention.record)[0]} className="max-w-full">
                      <RecordButton {...mention} onClick={() => onRecord(mention.record)} />
                    </li>
                  ))}
                </ul>
              )}
            </Answer>
          ),
        )}
        {turn && <Live turn={turn} record={record} />}
      </section>
      <p role="status" className="sr-only">
        {running ? t('assistant.answering') : turn?.status === 'done' ? turn.text : ''}
      </p>
      <Composer input={input} record={record} running={running} waiting={loading || failed} />
    </>
  )
}

const Question = ({ text }: { text: string }) => {
  const { t } = useTranslation()
  return (
    <p className="max-w-[85%] self-end rounded-xl bg-accent-soft px-3 py-2 text-sm break-words whitespace-pre-wrap">
      <span className="sr-only">{t('assistant.you')}: </span>
      {text}
    </p>
  )
}

/** Plain text only: the model may repeat what an outsider wrote, so nothing in it is made into a link or image. */
function Answer({ text, steps, children }: { text: string; steps: string[]; children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2 text-sm">
      {steps.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-muted">
          {steps.map((tool, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps are only ever added at the end
            <li key={index} className="flex items-center gap-1.5">
              <Check size={14} aria-hidden />
              {t([`assistant.step.${tool}`, 'assistant.step.other'] as never)}
            </li>
          ))}
        </ul>
      )}
      {text && <p className="break-words whitespace-pre-wrap">{text}</p>}
      {children}
    </div>
  )
}

function Live({ turn, record }: { turn: Turn; record: TimelineRecord | undefined }) {
  const { t } = useTranslation()
  return (
    <>
      <Question text={turn.question} />
      <Answer text={turn.text} steps={turn.steps}>
        {turn.status === 'running' && (
          <p className="flex items-center gap-1.5 text-muted">
            <LoaderCircle size={14} aria-hidden className="motion-safe:animate-spin" />
            {t('assistant.answering')}
          </p>
        )}
        {turn.status === 'stopped' && <p className="text-muted">{t('assistant.stopped')}</p>}
        {turn.status === 'failed' && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-xl bg-warning-soft p-3 text-warning">
            <p>{t([`assistant.errors.${turn.error}`, 'assistant.errors.UNAVAILABLE'] as never)}</p>
            <Button variant="outline" size="sm" className="text-ink" onClick={() => void ask(turn.question, record)}>
              {t('assistant.tryAgain')}
            </Button>
          </div>
        )}
      </Answer>
    </>
  )
}

const kinds = {
  contactId: { icon: User, key: 'contact' },
  companyId: { icon: Building2, key: 'company' },
  dealId: { icon: Kanban, key: 'deal' },
} as const

function RecordButton({ record, name, onClick }: { record: TimelineRecord; name: string; onClick: () => void }) {
  const { t } = useTranslation()
  const { icon: Icon, key } = kinds[Object.keys(record)[0] as keyof typeof kinds]
  return (
    <Button variant="outline" size="sm" className="max-w-full" onClick={onClick}>
      <Icon size={14} aria-hidden className="shrink-0" />
      <span className="truncate">{t(`assistant.record.${key}`, { name })}</span>
    </Button>
  )
}

/** The name of the record the question will be about, from what its panel already fetched. */
function useRecordName(record: TimelineRecord | undefined) {
  const contactId = record && 'contactId' in record ? record.contactId : undefined
  const companyId = record && 'companyId' in record ? record.companyId : undefined
  const dealId = record && 'dealId' in record ? record.dealId : undefined
  const contact = useQuery(trpc.contacts.get.queryOptions(contactId ? { id: contactId } : skipToken))
  const company = useQuery(trpc.companies.get.queryOptions(companyId ? { id: companyId } : skipToken))
  const deal = useQuery(trpc.deals.get.queryOptions(dealId ? { id: dealId } : skipToken))
  return contact.data?.name ?? company.data?.name ?? deal.data?.title
}

function Composer(props: {
  input: Ref<HTMLTextAreaElement>
  record: TimelineRecord | undefined
  running: boolean
  /** The chat is not on screen yet. */
  waiting: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const { draft } = useAssistant()
  const name = useRecordName(props.record)
  // An on-screen keyboard has no Shift+Enter: there Enter makes a new line and the button sends.
  const touch = useMediaQuery('(pointer: coarse)')
  const ready = !props.running && !props.waiting && !!draft.trim()

  function submit(event?: FormEvent) {
    event?.preventDefault()
    if (ready) void ask(draft, props.record)
  }

  return (
    <div className="border-t border-line p-3">
      {name && <p className="mb-2 truncate px-1 text-xs text-muted">{t('assistant.viewing', { name })}</p>}
      <form
        onSubmit={submit}
        className="flex items-end gap-2 rounded-xl border border-control bg-surface p-2 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-accent"
      >
        <label htmlFor={id} className="sr-only">
          {t('assistant.label')}
        </label>
        <textarea
          ref={props.input}
          id={id}
          rows={1}
          maxLength={maxAssistantTextLength}
          value={draft}
          placeholder={t('assistant.placeholder')}
          className="field-sizing-content max-h-40 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-sm outline-none placeholder:text-muted"
          onChange={(event) => setAssistant({ draft: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey || touch) return
            submit(event)
          }}
        />
        {props.running ? (
          // Keys of their own, so that a second click on Send cannot land on Stop's default action.
          <Button key="stop" variant="outline" size="sm" className="min-h-9" onClick={stopReply}>
            <Square size={14} aria-hidden />
            {t('assistant.stop')}
          </Button>
        ) : (
          <Button key="send" type="submit" size="sm" className="min-h-9" disabled={!ready}>
            <SendHorizontal size={16} aria-hidden />
            <span className="max-sm:sr-only">{t('assistant.send')}</span>
          </Button>
        )}
      </form>
    </div>
  )
}
