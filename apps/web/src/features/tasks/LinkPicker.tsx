import { useQuery } from '@tanstack/react-query'
import { Building2, Kanban, type LucideIcon, User } from 'lucide-react'
import { type KeyboardEvent, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RemovableChip } from '../../components/FilterChip.tsx'
import { cn } from '../../lib/cn.ts'
import { trpc } from '../../lib/trpc.ts'

export type LinkKind = 'deal' | 'contact' | 'company'
export interface Link {
  id: string
  name: string
}

const kinds: Record<LinkKind, LucideIcon> = { deal: Kanban, contact: User, company: Building2 }
const limit = 5

/** What the task is about: at most one deal, one contact and one company, found by typing a name. */
export function LinkPicker({
  links,
  onChange,
}: {
  links: Partial<Record<LinkKind, Link | null>>
  onChange: (kind: LinkKind, link: Link | null) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [picked, setPicked] = useState(0)
  const q = value.trim()

  const enabled = q.length > 0
  const deals = useQuery({ ...trpc.deals.list.queryOptions({ q, status: 'open', limit }), enabled })
  const contacts = useQuery({ ...trpc.contacts.list.queryOptions({ q, limit }), enabled })
  const companies = useQuery({ ...trpc.companies.list.queryOptions({ q, limit }), enabled })
  const options: (Link & { kind: LinkKind })[] = enabled
    ? [
        ...(deals.data?.items.map((d) => ({ kind: 'deal' as const, id: d.id, name: d.title })) ?? []),
        ...(contacts.data?.items.map((c) => ({ kind: 'contact' as const, id: c.id, name: c.name })) ?? []),
        ...(companies.data?.items.map((c) => ({ kind: 'company' as const, id: c.id, name: c.name })) ?? []),
      ]
    : []
  const searching = enabled && (deals.isFetching || contacts.isFetching || companies.isFetching)
  const active = Math.min(picked, options.length - 1)
  const open = options.length > 0

  function choose(option: (typeof options)[number]) {
    onChange(option.kind, { id: option.id, name: option.name })
    setValue('')
    input.current?.focus()
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (open) setPicked((active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
    } else if (event.key === 'Enter' && enabled) {
      // Enter chooses; it must not send the form while names are being looked up.
      event.preventDefault()
      const option = options[active]
      if (option) choose(option)
    } else if (event.key === 'Escape' && open) {
      setValue('')
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {t('tasks.form.link')}
      </label>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {(Object.keys(kinds) as LinkKind[]).map((kind) => {
          const link = links[kind]
          const Icon = kinds[kind]
          return link ? (
            <RemovableChip
              key={kind}
              removeLabel={t('tasks.form.unlink', { name: link.name })}
              onRemove={() => {
                onChange(kind, null)
                input.current?.focus()
              }}
            >
              <Icon size={14} aria-hidden />
              <span className="sr-only">{t(`tasks.form.kind.${kind}`)}: </span>
              {link.name}
            </RemovableChip>
          ) : null
        })}
      </div>
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? `${id}-listbox` : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        autoComplete="off"
        maxLength={200}
        placeholder={t('tasks.form.linkHint')}
        className="min-h-10 rounded-lg border border-control bg-surface px-3 text-sm"
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          setPicked(0)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setValue('')}
      />
      {open && (
        <div
          id={`${id}-listbox`}
          role="listbox"
          aria-label={t('tasks.form.link')}
          className="max-h-52 overflow-y-auto rounded-lg border border-line"
        >
          {options.map((option, index) => {
            const Icon = kinds[option.kind]
            return (
              // Chosen with the keyboard through the input above, which keeps the focus.
              // biome-ignore lint/a11y/useFocusableInteractive: focus stays on the combobox
              // biome-ignore lint/a11y/useKeyWithClickEvents: the input handles the keys
              <div
                key={`${option.kind}-${option.id}`}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                className={cn(
                  'flex min-h-10 cursor-pointer items-center gap-2 px-3 text-sm',
                  index === active && 'bg-accent-soft',
                )}
                // Before the input loses focus, which would close the list.
                onPointerDown={(event) => event.preventDefault()}
                onPointerMove={() => setPicked(index)}
                onClick={() => choose(option)}
              >
                <Icon size={14} aria-hidden className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{option.name}</span>
                <span className="text-xs text-muted">{t(`tasks.form.kind.${option.kind}`)}</span>
              </div>
            )
          })}
        </div>
      )}
      <p role="status" className="text-xs text-muted empty:hidden">
        {enabled && !open && !searching ? t('tasks.form.nothingFound') : ''}
      </p>
    </div>
  )
}
