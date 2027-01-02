import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { useReturnFocus } from '../../components/return-focus.ts'
import { Button } from '../../components/ui/button.tsx'
import { isMac } from '../../lib/shortcuts.ts'
import { useAssistantOffered } from '../assistant/offered.ts'
import { ShortcutsToggle } from './ShortcutsToggle.tsx'

const mod = isMac ? '⌘' : 'Ctrl'

const sections = [
  {
    name: 'general',
    rows: [
      ['search', [`${mod} K`, `${mod} F`]],
      ['create', ['C']],
      ['assistant', ['A']],
      ['find', ['/']],
      ['list', ['J', 'K']],
      ['open', ['Enter']],
      ['close', ['Esc']],
      ['help', ['?']],
    ],
  },
  {
    name: 'inbox',
    rows: [
      ['openChat', ['Enter']],
      ['send', ['Enter']],
      ['newLine', ['Shift Enter']],
      ['sendEmail', [`${mod} Enter`]],
      ['leaveChat', ['Esc']],
    ],
  },
  {
    name: 'board',
    rows: [
      ['moveDeal', ['Shift ←', 'Shift →']],
      ['moveMenu', ['M']],
      ['menuChoice', ['1–9', 'W', 'L']],
    ],
  },
  {
    name: 'calendar',
    rows: [
      ['moveTask', ['Shift ← → ↑ ↓']],
      ['complete', ['Space']],
      ['tomorrow', ['T']],
      ['pickDate', ['M']],
    ],
  },
] as const

export function HelpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation()
  const id = useId()
  const returnFocus = useReturnFocus()
  const assistant = useAssistantOffered()
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          {...returnFocus}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-surface sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[calc(100dvh-2rem)] sm:w-[30rem] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border sm:border-line"
        >
          <div className="flex items-center justify-between gap-2 p-4 pb-2 sm:px-6">
            <Dialog.Title className="text-lg font-semibold">{t('command.help')}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('command.close')}>
                <X size={18} aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          {/* Focusable, so that the keyboard can scroll it on a short screen. */}
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area needs to be reachable */}
          <section tabIndex={0} aria-label={t('command.help')} className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6">
            {sections.map((section) => (
              <div key={section.name} className="mb-3">
                <h3 id={`${id}-${section.name}`} className="py-1 text-xs text-muted">
                  {t(`command.sections.${section.name}`)}
                </h3>
                <dl aria-labelledby={`${id}-${section.name}`}>
                  {section.rows
                    .filter(([name]) => name !== 'assistant' || assistant)
                    .map(([name, keys]) => (
                      <div key={name} className="flex min-h-9 items-center justify-between gap-4 text-sm">
                        <dt>{t(`command.keys.${name}`)}</dt>
                        <dd className="flex flex-wrap justify-end gap-1">
                          {keys.map((key) => (
                            <kbd key={key} className="rounded-md border border-line px-2 py-0.5 font-sans text-xs">
                              {/* The other keys are labelled the same in every language. */}
                              {key === 'Space' ? t('tasks.calendar.space') : key}
                            </kbd>
                          ))}
                        </dd>
                      </div>
                    ))}
                </dl>
              </div>
            ))}
          </section>
          <div className="border-t border-line p-4 sm:px-6">
            <ShortcutsToggle />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
