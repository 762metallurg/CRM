import { isDayInRange, type Locale } from '@nytka/shared/constants'
import { Plus, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FormDialog } from '../../../components/FormDialog.tsx'
import { useReturnFocus } from '../../../components/return-focus.ts'
import { Button } from '../../../components/ui/button.tsx'
import { Field } from '../../../components/ui/field.tsx'
import type { DayMeeting } from '../../meetings/data.ts'
import type { Task } from '../data.ts'
import { formatLongDay } from '../format.ts'
import { useCalendar } from './context.ts'
import { dayEntries } from './entries.ts'
import { Item } from './Item.tsx'
import { MeetingItem } from './MeetingItem.tsx'

/** Everything due on one day, however much the grid had room for. */
export function DayDialog(props: { day: string; tasks: Task[]; meetings: DayMeeting[]; onClose: () => void }) {
  const { day, tasks, meetings, onClose } = props
  const { t, i18n } = useTranslation()
  const { add } = useCalendar()
  const returnFocus = useReturnFocus()
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          {...returnFocus}
          className="fixed inset-x-0 bottom-0 z-30 flex max-h-[80dvh] flex-col gap-2 rounded-t-2xl border border-line bg-surface p-4 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-96 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <Dialog.Title className="font-semibold">{formatLongDay(day, i18n.language as Locale)}</Dialog.Title>
              <p className="text-sm text-muted">
                {t('tasks.calendar.count', { count: tasks.length })}
                {meetings.length > 0 && ` · ${t('meetings.count', { count: meetings.length })}`}
              </p>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('tasks.form.close')}>
                <X size={18} aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto p-0.5">
            {dayEntries(tasks, meetings).map((entry) =>
              entry.task ? (
                <Item key={entry.key} task={entry.task} className="shrink-0" />
              ) : (
                <MeetingItem key={entry.key} meeting={entry.meeting} time={entry.time} className="shrink-0" />
              ),
            )}
          </div>
          <Button variant="outline" onClick={() => add({ day })}>
            <Plus size={16} aria-hidden />
            {t('tasks.calendar.addForDay')}
          </Button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** "Move to a date" for one task. */
export function PickDayDialog({
  task,
  onPick,
  onClose,
}: {
  task: Task
  onPick: (day: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [day, setDay] = useState(task.dueOn ?? '')
  const [submitted, setSubmitted] = useState(false)
  const error = submitted && day && !isDayInRange(day) ? t('tasks.form.dateRange') : undefined
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('tasks.calendar.moveTitle', { title: task.title })}
      submit={t('tasks.calendar.move')}
      cancel={t('tasks.form.cancel')}
      close={t('tasks.form.close')}
      onCancel={onClose}
      onSubmit={() => {
        setSubmitted(true)
        if (isDayInRange(day)) onPick(day)
      }}
      busy={false}
      error={error}
    >
      <Field
        label={t('tasks.form.date')}
        type="date"
        value={day}
        error={error}
        onChange={(event) => setDay(event.target.value)}
      />
    </FormDialog>
  )
}
