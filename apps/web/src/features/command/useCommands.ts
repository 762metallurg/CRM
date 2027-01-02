import { useRouter } from '@tanstack/react-router'
import { Building2, CircleCheck, Kanban, Keyboard, type LucideIcon, Mail, Sparkles, User } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { primarySections, secondarySections } from '../../components/nav.ts'
import { singleKeysEnabled } from '../../lib/shortcuts.ts'
import { useAssistantOffered } from '../assistant/offered.ts'
import { openAssistant } from '../assistant/store.ts'
import { useMailbox } from '../integrations/data.ts'
import { type CreateKind, openCreate, openHelp } from './store.ts'

export interface Command {
  key: string
  group: 'actions' | 'go'
  title: string
  icon: LucideIcon
  /** The single key that does the same. */
  hint?: string
  run: () => void
}

const creations: { kind: CreateKind; icon: LucideIcon; page: string }[] = [
  { kind: 'deal', icon: Kanban, page: '/deals' },
  { kind: 'contact', icon: User, page: '/contacts' },
  { kind: 'company', icon: Building2, page: '/companies' },
  { kind: 'task', icon: CircleCheck, page: '/tasks' },
  { kind: 'email', icon: Mail, page: '/inbox' },
]

/**
 * Everything the menu can do besides finding records. With `create`, only the new records, the one that belongs
 * to the page on screen first.
 */
export function useCommands(mode: 'all' | 'create'): Command[] {
  const { t } = useTranslation()
  const router = useRouter()
  const page = router.state.location.pathname
  // Writing an email is offered once there is something to send it through.
  const mail = useMailbox().offered
  const assistant = useAssistantOffered()

  const create: Command[] = creations
    .filter(({ kind }) => kind !== 'email' || mail)
    .sort((a, b) => Number(b.page === page) - Number(a.page === page))
    .map(({ kind, icon }) => ({
      key: `create-${kind}`,
      group: 'actions',
      title: t(`command.create.${kind}`),
      icon,
      run: () => openCreate(kind),
    }))
  if (mode === 'create') return create
  if (create[0] && singleKeysEnabled()) create[0] = { ...create[0], hint: 'C' }

  const ask: Command[] = assistant
    ? [
        {
          key: 'assistant',
          group: 'actions',
          title: t('assistant.askAbout'),
          icon: Sparkles,
          hint: singleKeysEnabled() ? 'A' : undefined,
          run: openAssistant,
        },
      ]
    : []

  return [
    ...create,
    ...ask,
    {
      key: 'help',
      group: 'actions',
      title: t('command.help'),
      icon: Keyboard,
      hint: singleKeysEnabled() ? '?' : undefined,
      run: openHelp,
    },
    ...[...primarySections, ...secondarySections].map(
      ({ to, key, icon }): Command => ({
        key: `go-${key}`,
        group: 'go',
        title: t(`nav.${key}`),
        icon,
        // The page that had the focus is gone, so it goes to the new one.
        run: () => void router.navigate({ to }).then(() => document.getElementById('content')?.focus()),
      }),
    ),
  ]
}

/** Every typed word starts a word of the title. */
export function matchingCommands(commands: Command[], term: string) {
  const words = term.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return commands.filter(({ title }) => {
    const parts = title.toLocaleLowerCase().split(/\s+/)
    return words.every((word) => parts.some((part) => part.startsWith(word)))
  })
}
