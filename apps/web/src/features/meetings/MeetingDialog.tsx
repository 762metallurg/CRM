import type { Locale } from '@nytka/shared/constants'
import { ExternalLink, Video, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useTranslation } from 'react-i18next'
import { useReturnFocus } from '../../components/return-focus.ts'
import { Button } from '../../components/ui/button.tsx'
import { useOpenRecord } from '../../lib/record.ts'
import { formatMeetingWhen, type Meeting, useMeetingTitle } from './data.ts'
import { TestBadge } from './TestBadge.tsx'

const link = 'flex min-h-9 items-center gap-2 text-sm text-accent hover:underline'

/** What is known about a meeting. It is changed in the calendar it comes from, not here. */
export default function MeetingDialog({
  meeting,
  onClose,
  onOpenContact,
}: {
  meeting: Meeting
  onClose: () => void
  /** Before the contact's panel opens, to close whatever else is over the page. */
  onOpenContact?: () => void
}) {
  const { t, i18n } = useTranslation()
  const title = useMeetingTitle()
  const openRecord = useOpenRecord()
  const returnFocus = useReturnFocus()
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          {...returnFocus}
          className="fixed inset-x-0 bottom-0 z-40 flex max-h-[80dvh] flex-col gap-3 overflow-y-auto rounded-t-2xl border border-line bg-surface p-4 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-96 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-xs text-muted">
                {t('meetings.meeting')}
                {meeting.test && <TestBadge />}
              </p>
              <Dialog.Title className="font-semibold break-words">{title(meeting)}</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('meetings.close')}>
                <X size={18} aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted">{t('meetings.when')}</dt>
            <dd>{formatMeetingWhen(meeting, i18n.language as Locale)}</dd>
            {meeting.location && (
              <>
                <dt className="text-muted">{t('meetings.location')}</dt>
                <dd className="break-words">{meeting.location}</dd>
              </>
            )}
            {meeting.contacts.length > 0 && (
              <>
                <dt className="text-muted">{t('meetings.people')}</dt>
                <dd className="flex flex-col items-start">
                  {meeting.contacts.map((contact) => (
                    <button
                      key={contact.id}
                      type="button"
                      className="min-h-6 rounded-sm text-left break-words text-accent hover:underline"
                      onClick={() => {
                        onClose()
                        onOpenContact?.()
                        void openRecord({ contactId: contact.id })
                      }}
                    >
                      {contact.name}
                    </button>
                  ))}
                </dd>
              </>
            )}
          </dl>
          {meeting.test && <p className="text-xs text-muted">{t('meetings.testNote')}</p>}
          {meeting.meetingUrl && (
            <a href={meeting.meetingUrl} target="_blank" rel="noreferrer" className={link}>
              <Video size={16} aria-hidden />
              {t('meetings.join')}
            </a>
          )}
          {meeting.url && (
            <a href={meeting.url} target="_blank" rel="noreferrer" className={link}>
              <ExternalLink size={16} aria-hidden />
              {t('meetings.openInCalendar')}
            </a>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
