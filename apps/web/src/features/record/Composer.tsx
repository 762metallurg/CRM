import type { TimelineRecord } from '@nytka/shared'
import { type InfiniteData, useMutation } from '@tanstack/react-query'
import { type FormEvent, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { useMounted } from '../../lib/mounted.ts'
import { optimistic } from '../../lib/optimistic.ts'
import { trpc } from '../../lib/trpc.ts'
import { lostDuration, type TimelinePage } from './data.ts'
import { timelineKey } from './Timeline.tsx'

// What was typed but not saved survives closing the panel.
const drafts = new Map<string, string>()

export function Composer({ record }: { record: TimelineRecord }) {
  const { t } = useTranslation()
  const id = useId()
  const draftKey = 'contactId' in record ? record.contactId : 'companyId' in record ? record.companyId : record.dealId
  const [body, setBody] = useState(() => drafts.get(draftKey) ?? '')
  const [failed, setFailed] = useState(false)
  const mounted = useMounted()

  const type = (next: string) => {
    drafts.set(draftKey, next)
    setBody(next)
  }

  // Shown at once, until the server answers.
  const pendingNote = optimistic<InfiniteData<TimelinePage>, { body: string }>(timelineKey(record), (data, input) => {
    const [first, ...rest] = data.pages
    if (!first) return data
    const pending = {
      id: `pending-${data.pages.length}-${first.items.length}`,
      type: 'note' as const,
      occurredAt: new Date().toISOString(),
      data: {},
      actorName: null,
      authorId: null,
      contactId: null,
      contactName: null,
      dealId: null,
      dealTitle: null,
      noteId: null,
      noteBody: input.body,
      messageBody: null,
      messageKind: null,
      messageDirection: null,
      conversationId: null,
      messageSubject: null,
      meetingTitle: null,
      meetingStartsAt: null,
      meetingAllDay: null,
      meetingEndsAt: null,
      meetingTest: null,
    }
    return { ...data, pages: [{ ...first, items: [pending, ...first.items] }, ...rest] }
  })
  const addToRecord = useMutation(trpc.contacts.addNote.mutationOptions(pendingNote))
  const addToDeal = useMutation(trpc.deals.addNote.mutationOptions(pendingNote))

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    const text = body.trim()
    if (!text) return
    setFailed(false)
    type('')
    try {
      if ('dealId' in record) await addToDeal.mutateAsync({ dealId: record.dealId, body: text })
      else await addToRecord.mutateAsync({ record, body: text })
    } catch {
      // Put the note back, above anything typed in the meantime.
      const typedSince = drafts.get(draftKey)
      type(typedSince ? `${text}\n${typedSince}` : text)
      setFailed(true)
      if (!mounted.current) toast.error(t('record.note.lost'), { description: text, duration: lostDuration })
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-2 rounded-xl border border-control bg-surface p-3 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-accent"
    >
      <label htmlFor={id} className="sr-only">
        {t('record.note.new')}
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={10_000}
        value={body}
        placeholder={t('record.note.placeholder')}
        className="field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted"
        onChange={(event) => type(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void submit(event)
        }}
      />
      {failed && (
        <p role="alert" className="text-xs text-danger">
          {t('record.note.failed')}
        </p>
      )}
      <Button type="submit" size="sm" className="self-end" disabled={!body.trim()}>
        {t('record.save')}
      </Button>
    </form>
  )
}
