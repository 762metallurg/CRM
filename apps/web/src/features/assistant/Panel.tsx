import { useSearch } from '@tanstack/react-router'
import { ArrowLeft, History, Plus, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useReturnFocus } from '../../components/return-focus.ts'
import { Button } from '../../components/ui/button.tsx'
import { type RecordSearch, useOpenRecord } from '../../lib/record.ts'
import { Chat } from './Chat.tsx'
import { Chats } from './Chats.tsx'
import { closeAssistant, showChat, useAssistant } from './store.ts'

export default function Panel() {
  const { t } = useTranslation()
  const { open, chatId } = useAssistant()
  const [history, setHistory] = useState(false)
  const { contact, company, deal } = useSearch({ strict: false }) as RecordSearch
  const record = contact
    ? { contactId: contact }
    : company
      ? { companyId: company }
      : deal
        ? { dealId: deal }
        : undefined
  const openRecord = useOpenRecord()
  const returnFocus = useReturnFocus()
  const input = useRef<HTMLTextAreaElement>(null)
  /** Set when closing for a record, whose panel takes the focus. */
  const leaving = useRef(false)

  const show = (id: string | null) => {
    if (id !== chatId) showChat(id)
    setHistory(false)
    requestAnimationFrame(() => input.current?.focus())
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && closeAssistant()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-40 flex w-full flex-col bg-surface shadow-2xl outline-none md:w-[30rem] md:border-l md:border-line"
          onOpenAutoFocus={(event) => {
            returnFocus.onOpenAutoFocus()
            leaving.current = false
            // On a touch screen focusing the field would raise the keyboard over the answer.
            if (!input.current || window.matchMedia('(pointer: coarse)').matches) return
            event.preventDefault()
            input.current.focus()
          }}
          onCloseAutoFocus={(event) => {
            if (leaving.current) event.preventDefault()
            else returnFocus.onCloseAutoFocus(event)
          }}
        >
          <header className="flex items-center gap-1 border-b border-line p-3">
            <Dialog.Title className="min-w-0 flex-1 truncate px-1 text-base font-semibold">
              {t(history ? 'assistant.chats' : 'assistant.title')}
            </Dialog.Title>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t(history ? 'assistant.back' : 'assistant.chats')}
              title={t(history ? 'assistant.back' : 'assistant.chats')}
              onClick={() => setHistory(!history)}
            >
              {history ? <ArrowLeft size={18} aria-hidden /> : <History size={18} aria-hidden />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('assistant.newChat')}
              title={t('assistant.newChat')}
              onClick={() => show(null)}
            >
              <Plus size={18} aria-hidden />
            </Button>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('assistant.close')}>
                <X size={18} aria-hidden />
              </Button>
            </Dialog.Close>
          </header>
          {history ? (
            <Chats current={chatId} onChoose={show} />
          ) : (
            <Chat
              input={input}
              record={record}
              onRecord={(next) => {
                leaving.current = true
                closeAssistant()
                void openRecord(next)
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
