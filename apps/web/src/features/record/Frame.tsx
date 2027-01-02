import { Sparkles, Trash2, TriangleAlert, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { useAssistantOffered } from '../assistant/offered.ts'
import { loadAssistantPanel, openAssistant } from '../assistant/store.ts'
import { isNotFound } from './data.ts'

/** Two letters for the avatar. A quoted name, as in ТОВ «Явір», stands without its legal form. */
function initials(name: string) {
  const words = (name.match(/[«"“](.+)[»"”]/)?.[1] ?? name).match(/[\p{L}\p{N}]+/gu) ?? []
  const [first = '', second] = words
  return (second ? `${first[0]}${second[0]}` : first.slice(0, 2)).toLocaleUpperCase()
}

function CloseButton() {
  const { t } = useTranslation()
  return (
    <Dialog.Close asChild>
      <Button variant="ghost" size="icon" className="shrink-0" aria-label={t('record.close')}>
        <X size={18} aria-hidden />
      </Button>
    </Dialog.Close>
  )
}

/** Header, fields on the left, composer and timeline on the right. On a phone the two are tabs. */
export function Frame(props: {
  name: string
  subtitle: (string | null)[]
  deleteLabel: string
  onDelete: () => void
  /** Under the header, in view on both phone tabs. */
  actions?: ReactNode
  fields: ReactNode
  activity: ReactNode
}) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<'history' | 'fields'>('history')
  const assistant = useAssistantOffered()
  return (
    <>
      <header className="flex items-start gap-3 border-b border-line p-4 md:px-6">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent"
        >
          {initials(props.name)}
        </span>
        <div className="min-w-0 flex-1">
          <Dialog.Title className="text-base font-semibold tracking-tight break-words sm:text-xl">
            {props.name}
          </Dialog.Title>
          <p className="text-sm break-words text-muted">{props.subtitle.filter(Boolean).join(' · ')}</p>
        </div>
        {assistant && (
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label={t('assistant.askAbout')}
            title={t('assistant.askAbout')}
            onPointerEnter={() => void loadAssistantPanel()}
            onClick={openAssistant}
          >
            <Sparkles size={18} aria-hidden />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          aria-label={props.deleteLabel}
          title={props.deleteLabel}
          onClick={props.onDelete}
        >
          <Trash2 size={18} aria-hidden />
        </Button>
        <CloseButton />
      </header>
      {props.actions}
      <fieldset className="mx-4 mt-3 flex w-fit gap-1 rounded-lg border border-line p-1 md:hidden">
        <legend className="sr-only">{t('record.show')}</legend>
        {(['history', 'fields'] as const).map((value) => (
          <Button
            key={value}
            size="sm"
            variant="ghost"
            aria-pressed={tab === value}
            className={cn(tab === value && 'bg-accent-soft text-ink')}
            onClick={() => setTab(value)}
          >
            {t(value === 'history' ? 'record.timeline.title' : 'record.fields')}
          </Button>
        ))}
      </fieldset>
      <div className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[15.5rem_1fr] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
        <div
          className={cn(
            'flex flex-col gap-4 border-line p-4 md:overflow-y-auto md:border-r md:px-5',
            tab !== 'fields' && 'max-md:hidden',
          )}
        >
          {props.fields}
        </div>
        <div
          className={cn(
            'flex min-w-0 flex-col gap-4 p-4 md:overflow-y-auto md:px-5',
            tab !== 'history' && 'max-md:hidden',
          )}
        >
          {props.activity}
        </div>
      </div>
    </>
  )
}

/** Shown until the record arrives, or when it cannot. */
export function Unavailable({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation()
  const missing = isNotFound(error)
  const title = !error ? t('app.loading') : missing ? t('record.notFound.title') : t('record.failed')
  return (
    <div className="flex flex-1 flex-col p-4 md:px-6">
      <div className="self-end">
        <CloseButton />
      </div>
      {!error ? (
        <>
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {/* Shaped like the header and timeline that are coming. */}
          <div aria-hidden className="flex flex-col gap-6 motion-safe:animate-pulse">
            {['w-52', 'w-60', 'w-72', 'w-80', 'w-64'].map((width) => (
              <div key={width} className="flex items-center gap-3">
                <div className="size-8 shrink-0 rounded-md bg-line" />
                <div className="flex min-w-0 flex-col gap-2">
                  <div className={cn('h-3 max-w-full rounded-full bg-line', width)} />
                  <div className="h-3 w-28 rounded-full bg-line" />
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="m-auto flex flex-col items-center gap-3 pb-16 text-center">
          <TriangleAlert size={28} aria-hidden className="text-danger" />
          <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
          <p className="max-w-sm text-sm text-muted">{t(missing ? 'record.notFound.body' : 'record.failedHint')}</p>
          {!missing && <Button onClick={onRetry}>{t('app.retry')}</Button>}
        </div>
      )}
    </div>
  )
}
