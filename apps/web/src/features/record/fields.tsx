import { type ReactNode, useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { Member } from './data.ts'
import { inputClass } from './InlineText.tsx'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="text-sm font-semibold">
        {title}
      </h3>
      {children}
    </section>
  )
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted">{label}</p>
      {children}
    </div>
  )
}

export function OwnerField({
  ownerId,
  ownerName,
  members,
  onChange,
}: {
  ownerId: string | null
  ownerName: string | null
  members: Member[]
  onChange: (owner: Member | null) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  // Keeps the current owner selectable while the members load, or after they leave the workspace.
  const options =
    ownerId && !members.some((m) => m.id === ownerId)
      ? [...members, { id: ownerId, name: ownerName ?? t('record.unknown') }]
      : members
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted">
        {t('record.owner')}
      </label>
      <select
        id={id}
        value={ownerId ?? ''}
        className={inputClass}
        onChange={(event) => onChange(options.find((m) => m.id === event.target.value) ?? null)}
      >
        <option value="">{t('record.noOwner')}</option>
        {options.map((member) => (
          <option key={member.id} value={member.id}>
            {member.name}
          </option>
        ))}
      </select>
    </div>
  )
}
