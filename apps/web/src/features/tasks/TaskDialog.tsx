import type { TimelineRecord } from '@nytka/shared'
import { isDayInRange } from '@nytka/shared/constants'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Field } from '../../components/ui/field.tsx'
import { timeOf, toInstant } from '../../lib/due.ts'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { trpc } from '../../lib/trpc.ts'
import type { Task, TaskPreset } from './data.ts'
import { type Link, type LinkKind, LinkPicker } from './LinkPicker.tsx'

type Links = Partial<Record<LinkKind, Link | null>>
interface Draft {
  title: string
  day: string
  time: string
  /** Undefined until chosen: the current user for a new task. */
  assigneeId?: string | null
  /** Only the links the person has changed. */
  links: Links
}

const draftOf = (task?: Task, preset?: TaskPreset): Draft => ({
  title: task?.title ?? '',
  day: task ? (task.dueOn ?? '') : (preset?.day ?? ''),
  time: task ? (task.dueAt ? timeOf(task.dueAt) : '') : (preset?.time ?? ''),
  assigneeId: task ? task.assigneeId : undefined,
  links: {},
})

/** The links a task itself has. The company its deal brings with it is not one of them. */
const linksOf = (task?: Task): Links => ({
  contact: task?.contactId ? { id: task.contactId, name: task.contactName ?? '' } : null,
  company: task?.ownCompanyId && task.companyName ? { id: task.ownCompanyId, name: task.companyName } : null,
  deal: task?.dealId ? { id: task.dealId, name: task.dealTitle ?? '' } : null,
})

/** The name of the record a new task was opened from. */
function usePresetLinks(record: TimelineRecord | undefined, enabled: boolean): Links {
  const contactId = record && 'contactId' in record ? record.contactId : undefined
  const companyId = record && 'companyId' in record ? record.companyId : undefined
  const dealId = record && 'dealId' in record ? record.dealId : undefined
  const contact = useQuery({
    ...trpc.contacts.get.queryOptions({ id: contactId ?? '' }),
    enabled: enabled && !!contactId,
  })
  const company = useQuery({
    ...trpc.companies.get.queryOptions({ id: companyId ?? '' }),
    enabled: enabled && !!companyId,
  })
  const deal = useQuery({ ...trpc.deals.get.queryOptions({ id: dealId ?? '' }), enabled: enabled && !!dealId })
  return {
    contact: contactId ? { id: contactId, name: contact.data?.name ?? '…' } : null,
    company: companyId ? { id: companyId, name: company.data?.name ?? '…' } : null,
    deal: dealId ? { id: dealId, name: deal.data?.title ?? '…' } : null,
  }
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Edits this task; creates one without it. */
  task?: Task
  /** The date and record a new task starts with. */
  preset?: TaskPreset
  toasterId?: string
}

export function TaskDialog({ open, onOpenChange, task, preset, toasterId }: Props) {
  const { t } = useTranslation()
  const assigneeFieldId = useId()
  // What was typed is kept when the dialog is closed, and replaced when it is opened for something else.
  // A task changed since, say moved in the calendar, is read afresh: an old draft would undo the change.
  const target = JSON.stringify(
    task
      ? [task.id, task.title, task.dueOn, task.dueAt, task.assigneeId, task.contactId, task.ownCompanyId, task.dealId]
      : (preset ?? {}),
  )
  const [state, setState] = useState(() => ({ target, draft: draftOf(task, preset), submitted: false }))
  if (open && state.target !== target) setState({ target, draft: draftOf(task, preset), submitted: false })
  const { draft, submitted } = state
  const edit = (changes: Partial<Draft>) => setState((s) => ({ ...s, draft: { ...s.draft, ...changes } }))

  const me = useQuery(trpc.identity.me.queryOptions()).data?.user
  const members = useQuery({ ...trpc.identity.members.queryOptions(), enabled: open }).data ?? []
  const presetLinks = usePresetLinks(task ? undefined : preset?.link, open)
  const links: Links = { ...(task ? linksOf(task) : presetLinks), ...draft.links }

  const create = useMutation(trpc.tasks.create.mutationOptions())
  const update = useMutation(trpc.tasks.update.mutationOptions())
  const { reset: resetCreate } = create
  const { reset: resetUpdate } = update
  useEffect(() => {
    if (!open) return
    resetCreate()
    resetUpdate()
  }, [open, resetCreate, resetUpdate])

  const assigneeId = draft.assigneeId === undefined ? (me?.id ?? null) : draft.assigneeId
  // Keeps the current assignee selectable while the members load, or after they leave the workspace.
  const options =
    task?.assigneeId && !members.some((m) => m.id === task.assigneeId)
      ? [...members, { id: task.assigneeId, name: task.assigneeName ?? '…' }]
      : members
  const titleError = submitted && !draft.title.trim() ? t('tasks.form.titleRequired') : undefined
  const badDay = draft.day !== '' && !isDayInRange(draft.day)
  const dateError = submitted && badDay ? t('tasks.form.dateRange') : undefined

  function done(message: string) {
    setState({ target: '', draft: draftOf(), submitted: false })
    onOpenChange(false)
    toast.success(message, { toasterId })
    void invalidateRecords()
  }

  function submit() {
    setState((s) => ({ ...s, submitted: true }))
    const title = draft.title.trim()
    if (!title || badDay) return
    const due = draft.day ? { on: draft.day, at: draft.time ? toInstant(draft.day, draft.time) : null } : null
    // A link that was not touched is not sent, so it stays as it is.
    const changed = task ? draft.links : links
    const ids = {
      ...(changed.contact !== undefined && { contactId: changed.contact?.id ?? null }),
      ...(changed.company !== undefined && { companyId: changed.company?.id ?? null }),
      ...(changed.deal !== undefined && { dealId: changed.deal?.id ?? null }),
    }
    const assignee = draft.assigneeId === undefined ? {} : { assigneeId: draft.assigneeId }
    // Rebuilt from the fields, an untouched date would lose what they do not show, such as seconds.
    const before = draftOf(task)
    const dated = draft.day !== before.day || draft.time !== before.time
    if (task)
      update.mutate(
        { id: task.id, title, ...(dated && { due }), ...assignee, ...ids },
        { onSuccess: () => done(t('tasks.form.saved', { title })) },
      )
    else
      create.mutate({ title, due, ...assignee, ...ids }, { onSuccess: () => done(t('tasks.form.created', { title })) })
  }

  const selectClass = 'min-h-10 rounded-lg border border-control bg-surface px-3 text-sm'

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(task ? 'tasks.form.editTitle' : 'tasks.form.addTitle')}
      submit={t('tasks.form.save')}
      cancel={t('tasks.form.cancel')}
      close={t('tasks.form.close')}
      onCancel={() => {
        setState({ target: '', draft: draftOf(), submitted: false })
        onOpenChange(false)
      }}
      onSubmit={submit}
      busy={create.isPending || update.isPending}
      error={titleError ?? dateError ?? (create.isError || update.isError ? t('tasks.form.failed') : undefined)}
    >
      <Field
        label={t('tasks.form.title')}
        value={draft.title}
        onChange={(event) => edit({ title: event.target.value })}
        maxLength={200}
        autoComplete="off"
        error={titleError}
        required
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={t('tasks.form.date')}
          type="date"
          value={draft.day}
          error={dateError}
          onChange={(event) => edit({ day: event.target.value })}
        />
        <Field
          label={t('tasks.form.time')}
          type="time"
          value={draft.day ? draft.time : ''}
          disabled={!draft.day}
          onChange={(event) => edit({ time: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={assigneeFieldId} className="text-sm font-medium">
          {t('tasks.form.assignee')}
        </label>
        <select
          id={assigneeFieldId}
          className={selectClass}
          value={assigneeId ?? ''}
          onChange={(event) => edit({ assigneeId: event.target.value || null })}
        >
          <option value="">{t('tasks.form.nobody')}</option>
          {options.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </div>
      <LinkPicker links={links} onChange={(kind, link) => edit({ links: { ...draft.links, [kind]: link } })} />
    </FormDialog>
  )
}
