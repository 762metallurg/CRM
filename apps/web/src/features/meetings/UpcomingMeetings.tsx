import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { useUpcomingMeetings } from './data.ts'
import { MeetingList } from './MeetingList.tsx'

/** A contact's next meetings. Nothing is drawn when there are none: not everyone connects a calendar. */
export function UpcomingMeetings({ contactId }: { contactId: string }) {
  const { t } = useTranslation()
  const headingId = useId()
  const query = useUpcomingMeetings(contactId)
  const meetings = query.data ?? []
  if (query.isError && !query.data)
    return (
      <div role="alert" className="flex items-center gap-2 text-sm">
        {t('meetings.loadFailed')}
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          {t('meetings.retry')}
        </Button>
      </div>
    )
  if (meetings.length === 0) return null
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="text-sm font-semibold">
        {t('meetings.upcoming')}
      </h3>
      <MeetingList meetings={meetings} labelledBy={headingId} dated />
    </section>
  )
}
