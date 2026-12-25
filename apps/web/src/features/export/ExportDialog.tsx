import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { delimiterFor } from '../../lib/csv-write.ts'
import { download } from '../../lib/download.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { contactsFile, type Format, fileName, formats } from './file.ts'

export interface ExportFilters {
  q?: string
  sort?: 'name' | 'recent' | 'created'
  ownerIds?: string[]
  activeWithinDays?: number
}

const separators = { auto: '', comma: ',', semicolon: ';', tab: '\t' } as const
type Separator = keyof typeof separators

const remembered = <T extends string>(key: string, options: readonly T[], fallback: T) =>
  options.find((option) => option === localStorage.getItem(key)) ?? fallback

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  filters: ExportFilters
}

export default function ExportDialog({ open, onOpenChange, filters }: Props) {
  const { t, i18n } = useTranslation()
  const [format, setFormat] = useState(() => remembered('export.format', formats, 'xlsx'))
  const [separator, setSeparator] = useState(() =>
    remembered('export.separator', Object.keys(separators) as Separator[], 'auto'),
  )
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // Closing the dialog while the file is being made cancels the download.
  const attempt = useRef(0)
  const { sort, ...matching } = filters
  const count = useQuery(trpc.contacts.count.queryOptions(matching, { enabled: open }))

  function close() {
    attempt.current++
    setBusy(false)
    setFailed(false)
    onOpenChange(false)
  }

  async function run() {
    const current = ++attempt.current
    setBusy(true)
    setFailed(false)
    try {
      const contacts = await queryClient.fetchQuery({
        ...trpc.contacts.export.queryOptions(filters),
        staleTime: 0,
        gcTime: 0,
      })
      const file =
        contacts.length > 0 &&
        (await contactsFile(format, contacts, separators[separator] || delimiterFor(i18n.language), t))
      if (current !== attempt.current) return
      if (file) {
        download(fileName(format), file)
        toast.success(t('export.done', { count: contacts.length }))
      } else toast(t('export.nothing'))
      close()
    } catch {
      if (current !== attempt.current) return
      setFailed(true)
      setBusy(false)
    }
  }

  const choose = (next: Format) => {
    setFormat(next)
    localStorage.setItem('export.format', next)
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={t('export.title')}
      submit={busy ? t('export.working') : t('export.submit')}
      cancel={t('export.cancel')}
      close={t('export.close')}
      onCancel={close}
      onSubmit={() => void run()}
      busy={busy}
      error={failed ? t('export.failed') : undefined}
    >
      <p role="status" className="text-sm text-muted">
        {count.data === undefined ? '\u00a0' : t('export.matching', { count: count.data })}
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('export.format')}</legend>
        {formats.map((option) => (
          <label
            key={option}
            className="flex cursor-pointer items-start gap-3 rounded-lg border border-control p-3 has-checked:border-accent has-checked:bg-accent-soft"
          >
            <input
              type="radio"
              name="format"
              className="mt-0.5 size-4 accent-accent"
              checked={format === option}
              onChange={() => choose(option)}
              aria-labelledby={`export-${option}`}
              aria-describedby={`export-${option}-hint`}
            />
            <span>
              <span id={`export-${option}`} className="block text-sm font-medium">
                {t(`export.formats.${option}.name`)}
              </span>
              <span id={`export-${option}-hint`} className="block text-xs text-muted">
                {t(`export.formats.${option}.hint`)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {format === 'csv' && (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t('export.separator')}
          <select
            className="min-h-10 rounded-lg border border-control bg-surface px-2 text-sm font-normal"
            value={separator}
            onChange={(event) => {
              const next = event.target.value as Separator
              setSeparator(next)
              localStorage.setItem('export.separator', next)
            }}
          >
            {(Object.keys(separators) as Separator[]).map((option) => (
              <option key={option} value={option}>
                {t(`export.separators.${option}`)}
              </option>
            ))}
          </select>
        </label>
      )}
    </FormDialog>
  )
}
