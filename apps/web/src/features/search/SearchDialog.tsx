import type { Locale } from '@nytka/shared/constants'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Command } from 'cmdk'
import { Building2, Kanban, type LucideIcon, Search, StickyNote, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { formatMoney } from '../../lib/money.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { trpc } from '../../lib/trpc.ts'
import { loadCommandDialogs } from '../command/store.ts'
import { matchingCommands, useCommands } from '../command/useCommands.ts'
import { searchMode, searchOpener, setSearchOpen, useSearchOpen } from './store.ts'

const minTermLength = 2
/** Most answers come sooner, and placeholders flashing for a moment feel slower than none. */
const skeletonDelayMs = 250

export default function SearchDialog() {
  const { t } = useTranslation()
  const open = useSearchOpen()
  const chosen = useRef<(() => void) | null>(null)

  useEffect(() => {
    // A failed load is left for the choice that needs it to report.
    loadCommandDialogs().catch(() => {})
  }, [])

  return (
    <Dialog.Root open={open} onOpenChange={(next) => setSearchOpen(next)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            // Focus returns first, so that what opens next knows where to send it when it closes.
            searchOpener()?.focus()
            chosen.current?.()
            chosen.current = null
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-surface md:top-[15vh] md:bottom-auto md:left-1/2 md:right-auto md:max-h-[70dvh] md:w-[37.5rem] md:-translate-x-1/2 md:rounded-xl md:border md:border-line md:shadow-2xl"
        >
          <Dialog.Title className="sr-only">
            {t(searchMode() === 'create' ? 'command.createTitle' : 'search.title')}
          </Dialog.Title>
          <Menu
            mode={searchMode()}
            onSelect={(run) => {
              chosen.current = run
              setSearchOpen(false)
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const initials = (name: string) =>
  name
    .split(' ')
    .slice(0, 2)
    .map((word) => [...word][0])
    .join('')
    .toLocaleUpperCase('uk')

/** True once `active` has stayed true for `ms`. */
function useLasting(active: boolean, ms: number) {
  const [elapsed, setElapsed] = useState(false)
  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => setElapsed(true), ms)
    return () => {
      clearTimeout(timer)
      setElapsed(false)
    }
  }, [active, ms])
  return active && elapsed
}

interface Option {
  key: string
  run: () => void
  icon?: LucideIcon
  initials?: string
  title: string
  detail?: string
  /** The single key that does the same. */
  hint?: string
}

/** Mounted only while the dialog is open, so every search starts empty. */
function Menu({ mode, onSelect }: { mode: 'all' | 'create'; onSelect: (run: () => void) => void }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const openRecord = useOpenRecord()
  const commands = useCommands(mode)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  /** The arrows or the pointer are choosing; until then cmdk's own picks are not taken. */
  const choosing = useRef(false)
  const [value, setValue] = useState('')
  /** Set by the arrows or the pointer; otherwise the first result is the active one. */
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [enterPending, setEnterPending] = useState(false)
  const term = value.trim()

  const searching = mode === 'all' && term.length >= minTermLength
  // Sent on every keystroke. Each term is its own query, so a late answer to an earlier one is never shown
  // in place of a newer one.
  const query = useQuery(
    trpc.search.global.queryOptions(
      { q: term },
      // Records change elsewhere in the app, so a cached answer is only a placeholder.
      { enabled: searching, placeholderData: keepPreviousData, staleTime: 0 },
    ),
  )
  const data = searching ? query.data : undefined
  /** The list still answers an earlier term. */
  const stale = query.isPlaceholderData || (!query.data && query.isFetching)

  const groups: { name: string; label: string; options: Option[] }[] = [
    {
      name: 'contacts',
      label: t('search.contacts'),
      options: (data?.contacts ?? []).map((c) => ({
        key: `contact-${c.id}`,
        run: () => void openRecord({ contactId: c.id }),
        initials: initials(c.name),
        title: c.name,
        detail: [c.companyName, term.includes('@') ? (c.email ?? c.phone) : (c.phone ?? c.email)]
          .filter(Boolean)
          .join(' · '),
      })),
    },
    {
      name: 'companies',
      label: t('search.companies'),
      options: (data?.companies ?? []).map((c) => ({
        key: `company-${c.id}`,
        run: () => void openRecord({ companyId: c.id }),
        icon: Building2,
        title: c.name,
        detail: c.domain ?? '',
      })),
    },
    {
      name: 'deals',
      label: t('search.deals'),
      options: (data?.deals ?? []).map((d) => ({
        key: `deal-${d.id}`,
        run: () => void openRecord({ dealId: d.id }),
        icon: Kanban,
        title: d.title,
        detail: [
          d.companyName,
          formatMoney(d.amount, d.currency, locale),
          d.status === 'open' ? d.stageName : t(`deals.status.${d.status}`),
        ]
          .filter(Boolean)
          .join(' · '),
      })),
    },
    {
      name: 'notes',
      label: t('search.notes'),
      options: (data?.notes ?? []).map((n) => ({
        key: `note-${n.id}`,
        run: () => void openRecord(n.record),
        icon: StickyNote,
        title: n.name,
        detail: n.snippet,
      })),
    },
  ].filter((group) => group.options.length > 0)
  // People listed only for their company follow it, so that Enter on a company's name opens the company.
  if (data?.contacts.every((c) => c.viaCompany))
    groups.sort((a, b) => Number(b.name === 'companies') - Number(a.name === 'companies'))

  // Commands come first: they are matched at once, so what Enter does never waits for the server.
  const matching = matchingCommands(commands, term)
  const commandGroups = (['actions', 'go'] as const).map((group) => ({
    name: group,
    label: t(`command.${group}`),
    options: matching.filter((command) => command.group === group) as Option[],
  }))
  groups.unshift(...commandGroups.filter((group) => group.options.length > 0))

  const options = groups.flatMap((group) => group.options)
  const first = options[0]
  const active = options.find((option) => option.key === pickedKey) ?? first
  const activeKey = active?.key

  // cmdk names the active option to screen readers only when it picked the option itself.
  useEffect(() => {
    const selected = activeKey ? list.current?.querySelector('[aria-selected="true"]') : null
    if (selected) input.current?.setAttribute('aria-activedescendant', selected.id)
    else input.current?.removeAttribute('aria-activedescendant')
    selected?.scrollIntoView({ block: 'nearest' })
  })

  // Enter pressed before the answer arrived opens its first result, never one from an earlier term.
  useEffect(() => {
    if (!enterPending || stale) return
    setEnterPending(false)
    if (first) onSelect(first.run)
  }, [enterPending, stale, first, onSelect])

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') choosing.current = true
    // These move the caret in what was typed, not the choice in the list.
    else if (event.key === 'Home' || event.key === 'End') event.stopPropagation()
    else if (event.key === 'Enter' && searching && stale && !pickedKey && matching.length === 0) {
      event.preventDefault()
      setEnterPending(true)
    }
  }

  const failed = searching && query.isError && !stale
  const loading = searching && !data && !failed
  // "Nothing found" stays while the next term is on its way, so that it does not blink with each letter.
  // The create menu has nothing to wait for: no match is the answer at once.
  const empty = (searching || mode === 'create') && !loading && !failed && options.length === 0
  const slow = useLasting(loading, skeletonDelayMs)
  let status = ''
  if (!searching) status = options.length > 0 ? '' : t('search.hint')
  else if (loading) status = slow ? t('search.loading') : ''
  else if (!failed && options.length > 0) status = t('search.count', { count: options.length })

  return (
    <Command
      label={t(mode === 'create' ? 'command.createTitle' : 'search.title')}
      shouldFilter={false}
      loop
      // Ctrl+K closes the dialog; cmdk would take it for "up".
      vimBindings={false}
      value={activeKey ?? ''}
      onValueChange={(key) => {
        if (choosing.current) setPickedKey(key)
      }}
      className="flex min-h-0 flex-col max-md:flex-1"
    >
      <div className="flex items-center gap-2 p-3 md:border-b md:border-line md:py-2 md:pr-2 md:pl-4">
        <div className="flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-control px-3 has-focus-visible:border-accent md:border-0 md:px-0">
          <Search size={18} aria-hidden className="shrink-0 text-muted" />
          <Command.Input
            ref={input}
            inputMode="search"
            enterKeyHint="search"
            maxLength={200}
            placeholder={t('search.placeholder')}
            value={value}
            onValueChange={(next) => {
              choosing.current = false
              setValue(next)
              setPickedKey(null)
              setEnterPending(false)
            }}
            onKeyDown={onKeyDown}
            className="min-h-10 min-w-0 flex-1 bg-transparent text-base placeholder:text-muted focus-visible:outline-hidden"
          />
        </div>
        <Dialog.Close asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('search.close')}
            // Enter on this button closes; it does not choose from the list.
            onKeyDown={(event) => event.key === 'Enter' && event.stopPropagation()}
          >
            <X size={18} aria-hidden className="md:hidden" />
            <span className="hidden text-xs md:inline">Esc</span>
          </Button>
        </Dialog.Close>
      </div>

      <div
        role="status"
        className={cn('px-4 py-8 text-center text-sm text-muted', (loading || options.length > 0) && 'sr-only')}
      >
        {empty ? (
          <>
            <Search size={20} aria-hidden className="mx-auto mb-3" />
            <p className="mb-1 text-base font-semibold text-ink">{t('search.emptyTitle')}</p>
            <p>{t('search.emptyHint')}</p>
          </>
        ) : (
          status
        )}
      </div>

      {slow && (
        <div aria-hidden className="flex flex-col gap-2 p-2">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-12 rounded-lg bg-line motion-safe:animate-pulse" />
          ))}
        </div>
      )}

      {failed && (
        <div className="flex flex-col items-center gap-3 px-4 pb-6 text-center">
          <p role="alert" className="text-sm text-danger">
            {t('search.error')}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
            onKeyDown={(event) => event.key === 'Enter' && event.stopPropagation()}
          >
            {t('search.retry')}
          </Button>
        </div>
      )}

      <Command.List
        ref={list}
        label={t('search.results')}
        className={cn('min-h-0 overflow-y-auto', options.length > 0 && 'p-2')}
      >
        {groups.map((group) => (
          <Command.Group
            key={group.name}
            heading={group.label}
            className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted"
          >
            {group.options.map((option) => (
              <Command.Item
                key={option.key}
                value={option.key}
                onPointerMove={() => {
                  choosing.current = true
                }}
                onSelect={() => onSelect(option.run)}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5',
                  // Cards on a phone, plain rows where the list is compact.
                  'border border-line max-md:mb-2 max-md:py-3 md:border-0',
                  // The bar marks the active row without relying on its faint background.
                  'aria-selected:bg-accent-soft aria-selected:shadow-[inset_3px_0_0_var(--accent)]',
                )}
              >
                {option.icon ? (
                  <option.icon size={18} aria-hidden className="mx-1.5 shrink-0 text-muted" />
                ) : (
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent"
                  >
                    {option.initials}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{option.title}</span>
                  {option.detail && <span className="block truncate text-xs text-muted">{option.detail}</span>}
                </span>
                {option.hint && (
                  <kbd aria-hidden className="font-sans text-xs text-muted max-md:hidden">
                    {option.hint}
                  </kbd>
                )}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </Command>
  )
}
