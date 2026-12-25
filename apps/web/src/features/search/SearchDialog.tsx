import type { RecordRef } from '@nytka/shared'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Building2, type LucideIcon, Search, StickyNote, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { trpc } from '../../lib/trpc.ts'
import { searchOpener, setSearchOpen, useSearchOpen } from './store.ts'

const minTermLength = 2
/** Most answers come sooner, and placeholders flashing for a moment feel slower than none. */
const skeletonDelayMs = 250

export default function SearchDialog() {
  const { t } = useTranslation()
  const open = useSearchOpen()
  const openRecord = useOpenRecord()
  const chosen = useRef<RecordRef | null>(null)

  return (
    <Dialog.Root open={open} onOpenChange={setSearchOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            // Focus returns first, so the record panel knows where to send it when it closes.
            searchOpener()?.focus()
            if (chosen.current) void openRecord(chosen.current)
            chosen.current = null
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-surface md:top-[15vh] md:bottom-auto md:left-1/2 md:right-auto md:max-h-[70dvh] md:w-[37.5rem] md:-translate-x-1/2 md:rounded-xl md:border md:border-line md:shadow-2xl"
        >
          <Dialog.Title className="sr-only">{t('search.title')}</Dialog.Title>
          <Combobox
            onSelect={(record) => {
              chosen.current = record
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
  record: RecordRef
  icon?: LucideIcon
  initials?: string
  title: string
  detail: string
}

/** Mounted only while the dialog is open, so every search starts empty. */
function Combobox({ onSelect }: { onSelect: (record: RecordRef) => void }) {
  const { t } = useTranslation()
  const id = useId()
  const [value, setValue] = useState('')
  /** Set by the arrows or the pointer; otherwise the first result is the active one. */
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [enterPending, setEnterPending] = useState(false)
  const term = value.trim()

  const searching = term.length >= minTermLength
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
        record: { contactId: c.id },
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
        record: { companyId: c.id },
        icon: Building2,
        title: c.name,
        detail: c.domain ?? '',
      })),
    },
    {
      name: 'notes',
      label: t('search.notes'),
      options: (data?.notes ?? []).map((n) => ({
        key: `note-${n.id}`,
        record: n.record,
        icon: StickyNote,
        title: n.name,
        detail: n.snippet,
      })),
    },
  ].filter((group) => group.options.length > 0)
  // People listed only for their company follow it, so that Enter on a company's name opens the company.
  if (data?.contacts.every((c) => c.viaCompany))
    groups.sort((a, b) => Number(b.name === 'companies') - Number(a.name === 'companies'))

  const options = groups.flatMap((group) => group.options)
  const active = options.find((option) => option.key === pickedKey) ?? options[0]
  const optionId = (option: Option) => `${id}-${option.key}`
  const activeId = active && optionId(active)

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  // Enter pressed before the answer arrived opens its first result, never one from an earlier term.
  const first = options[0]
  useEffect(() => {
    if (!enterPending || stale) return
    setEnterPending(false)
    if (first) onSelect(first.record)
  }, [enterPending, stale, first, onSelect])

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!active) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = options[(options.indexOf(active) + step + options.length) % options.length]
      setPickedKey(next?.key ?? null)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (stale && !pickedKey && searching) setEnterPending(true)
      else if (active) onSelect(active.record)
    }
  }

  const failed = searching && query.isError && !stale
  const loading = searching && !data && !failed
  // "Nothing found" stays while the next term is on its way, so that it does not blink with each letter.
  const empty = searching && !loading && !failed && options.length === 0
  const slow = useLasting(loading, skeletonDelayMs)
  let status = ''
  if (!searching) status = t('search.hint')
  else if (loading) status = slow ? t('search.loading') : ''
  else if (!failed && options.length > 0) status = t('search.count', { count: options.length })

  return (
    <>
      <div className="flex items-center gap-2 p-3 md:border-b md:border-line md:py-2 md:pr-2 md:pl-4">
        <div className="flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-control px-3 has-focus-visible:border-accent md:border-0 md:px-0">
          <Search size={18} aria-hidden className="shrink-0 text-muted" />
          <input
            role="combobox"
            aria-label={t('search.title')}
            aria-autocomplete="list"
            aria-expanded={options.length > 0}
            aria-controls={options.length > 0 ? `${id}-listbox` : undefined}
            aria-activedescendant={activeId}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            placeholder={t('search.placeholder')}
            value={value}
            onChange={(event) => {
              setValue(event.target.value)
              setPickedKey(null)
              setEnterPending(false)
            }}
            onKeyDown={onKeyDown}
            className="min-h-10 min-w-0 flex-1 bg-transparent text-base placeholder:text-muted focus-visible:outline-hidden"
          />
        </div>
        <Dialog.Close asChild>
          <Button variant="ghost" size="sm" aria-label={t('search.close')}>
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
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t('search.retry')}
          </Button>
        </div>
      )}

      {options.length > 0 && !failed && (
        <div
          id={`${id}-listbox`}
          role="listbox"
          aria-label={t('search.results')}
          // Focus stays in the input; this only lets the scrolling area be reached without a pointer.
          tabIndex={-1}
          className="min-h-0 overflow-y-auto p-2"
        >
          {groups.map((group) => (
            // biome-ignore lint/a11y/useSemanticElements: a listbox groups its options with role="group"
            <div key={group.name} role="group" aria-labelledby={`${id}-${group.name}`}>
              <div id={`${id}-${group.name}`} role="presentation" className="px-3 py-1.5 text-xs text-muted">
                {group.label}
              </div>
              {group.options.map((option) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are handled by the combobox input
                <div
                  key={option.key}
                  id={optionId(option)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={option === active}
                  // Keeps focus in the input.
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerMove={() => setPickedKey(option.key)}
                  onClick={() => onSelect(option.record)}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5',
                    // Cards on a phone, plain rows where the list is compact.
                    'border border-line not-last:mb-2 max-md:py-3 md:border-0 md:not-last:mb-0',
                    // The bar marks the active row without relying on its faint background.
                    option === active && 'bg-accent-soft shadow-[inset_3px_0_0_var(--accent)]',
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
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{option.title}</span>
                    {option.detail && <span className="block truncate text-xs text-muted">{option.detail}</span>}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
