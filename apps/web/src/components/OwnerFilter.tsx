import { useQuery } from '@tanstack/react-query'
import { Check, User } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { useTranslation } from 'react-i18next'
import { trpc } from '../lib/trpc.ts'
import { RemovableChip } from './FilterChip.tsx'
import { Button } from './ui/button.tsx'

/** Picks any number of owners for a list or a board: a chip for each, and a menu to tick more. */
export function OwnerFilter({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
  const { t } = useTranslation()
  const members = useQuery(trpc.identity.members.queryOptions()).data
  const without = (id: string) => selected.filter((one) => one !== id)

  return (
    <>
      {selected.map((id) => {
        // Somebody may have left the team since the address was copied.
        const name = members?.find((member) => member.id === id)?.name ?? t('team.owners.unknown')
        return (
          <RemovableChip key={id} removeLabel={t('team.owners.clear', { name })} onRemove={() => onChange(without(id))}>
            {t('team.owners.chip', { name })}
          </RemovableChip>
        )
      })}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="ghost">
            <User size={16} aria-hidden />
            {t('team.owners.filter')}
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            className="z-30 min-w-44 rounded-lg border border-line bg-surface p-1 text-ink shadow-lg"
          >
            {members?.map((member) => (
              <DropdownMenu.CheckboxItem
                key={member.id}
                checked={selected.includes(member.id)}
                onCheckedChange={(on) => onChange(on ? [...selected, member.id] : without(member.id))}
                // The menu stays open, to tick several.
                onSelect={(event) => event.preventDefault()}
                className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-sm outline-none data-highlighted:bg-accent-soft"
              >
                <span className="flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check size={16} aria-hidden />
                  </DropdownMenu.ItemIndicator>
                </span>
                {member.name}
              </DropdownMenu.CheckboxItem>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>
  )
}
