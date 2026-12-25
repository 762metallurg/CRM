import type { ImportDropReason, ImportSkipReason } from '@nytka/shared'
import { maxImportRows } from '@nytka/shared/constants'
import { useMutation } from '@tanstack/react-query'
import { ArrowRight, Paperclip, TriangleAlert, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { csvBlob, delimiterFor, toCsv } from '../../lib/csv-write.ts'
import { download } from '../../lib/download.ts'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { trpc } from '../../lib/trpc.ts'
import { assign, detectMapping, hasName, type Target, targets, toBatches, toImportRow } from './mapping.ts'
import { BadQuotes, parseSheet, type Sheet } from './parse.ts'

const maxFileBytes = 10 * 1024 * 1024
const maxFileRows = 50_000
const previewRows = 5
const reportRows = 100

interface Skipped {
  line: number
  cells: string[]
  reason: ImportSkipReason
}

/** An imported row with values left out of it. */
interface Dropped {
  line: number
  cells: string[]
  problems: { reason: ImportDropReason; values: string[] }[]
}

interface Run {
  /** Rows the server has answered for. */
  done: number
  imported: number
  skipped: Skipped[]
  dropped: Dropped[]
  status: 'running' | 'failed' | 'stopped' | 'finished'
}

interface Props {
  onClose: () => void
  returnFocus: () => void
}

export default function ImportDialog({ onClose, returnFocus }: Props) {
  const { t, i18n } = useTranslation()
  const [file, setFile] = useState<{ name: string; sheet: Sheet } | null>(null)
  const [fileError, setFileError] = useState<{
    key: 'tooBig' | 'tooMany' | 'empty' | 'unreadable' | 'badQuotes'
    name: string
    line?: number
  }>()
  const [checking, setChecking] = useState(false)
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const [mapping, setMapping] = useState<Target[]>([])
  const [run, setRun] = useState<Run | null>(null)
  const stop = useRef(false)
  const title = useRef<HTMLHeadingElement>(null)
  const { mutateAsync } = useMutation(trpc.contacts.import.mutationOptions())
  const running = run?.status === 'running'
  const step = run ? 'report' : !file ? 'file' : checking ? 'check' : 'columns'

  // The control that had focus is gone after a step change, so start reading from the title.
  useEffect(() => {
    if (step !== 'file' || running) title.current?.focus()
  }, [step, running])

  useEffect(() => {
    if (!running) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [running])

  async function choose(chosen: File) {
    setFileError(undefined)
    const fail = (key: NonNullable<typeof fileError>['key']) => setFileError({ key, name: chosen.name })
    if (chosen.size > maxFileBytes) return fail('tooBig')
    try {
      const sheet = parseSheet(await chosen.arrayBuffer())
      if (sheet.rows.length === 0) return fail('empty')
      if (sheet.rows.length > maxFileRows) return fail('tooMany')
      setMapping(detectMapping(sheet.headers))
      setFile({ name: chosen.name, sheet })
    } catch (error) {
      if (error instanceof BadQuotes) setFileError({ key: 'badQuotes', name: chosen.name, line: error.line })
      else fail('unreadable')
    }
  }

  /** Sends the rows from `from` onwards, one batch after another. */
  async function send(sheet: Sheet, from: Run) {
    stop.current = false
    let current: Run = { ...from, status: 'running' }
    setRun(current)
    const rest = sheet.rows.slice(current.done)
    const batches = toBatches(
      rest.map((row) => toImportRow(row.cells, mapping)),
      maxImportRows,
    )
    try {
      for (const rows of batches) {
        if (stop.current) break
        const result = await mutateAsync({ rows })
        const offset = current.done
        current = {
          ...current,
          done: offset + rows.length,
          imported: current.imported + result.imported,
          skipped: current.skipped.concat(
            result.skipped.map(({ index, reason }) => {
              const row = sheet.rows[offset + index] as Sheet['rows'][number]
              return { ...row, reason }
            }),
          ),
          dropped: current.dropped.concat(
            result.dropped.map(({ index, ...left }) => ({
              ...(sheet.rows[offset + index] as Sheet['rows'][number]),
              ...left,
            })),
          ),
        }
        setRun(current)
      }
      setRun({ ...current, status: current.done < sheet.rows.length ? 'stopped' : 'finished' })
    } catch {
      setRun({ ...current, status: 'failed' })
    }
    void invalidateRecords()
  }

  /** The file's own rows with a column saying what happened, to fix and look up. */
  function downloadRows(name: string, sheet: Sheet, rows: { cells: string[]; why: string }[]) {
    const lines = rows.map((r) => [...sheet.headers.map((_, i) => r.cells[i] ?? ''), r.why])
    download(name, csvBlob(toCsv([[...sheet.headers, t('csv.reasonColumn')], ...lines], delimiterFor(i18n.language))))
  }

  const whyDropped = ({ problems }: Dropped) => problems.map((p) => t(`csv.dropped.${p.reason}`)).join('; ')

  /** The value that got the row skipped, to find and fix it by. */
  function culprit({ cells, reason }: Skipped) {
    const row = toImportRow(cells, mapping)
    if (reason === 'duplicateEmail') return row.emails.join(', ')
    if (reason === 'duplicatePhone') return row.phones.join(', ')
    return row.name || '—'
  }

  let body: ReactNode
  if (!file) {
    body = (
      <>
        {fileError && (
          <p role="alert" className="flex gap-2 rounded-lg border border-danger p-3 text-sm text-danger">
            <TriangleAlert size={18} aria-hidden className="shrink-0" />
            {t(`csv.fileError.${fileError.key}`, { name: fileError.name, line: fileError.line })}
          </p>
        )}
        {/* Dropping is a shortcut; the button does the same for pointer and keyboard. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: see above. */}
        <div
          className={`flex flex-col items-center gap-2 rounded-xl border border-dashed border-control p-8 text-center ${dragging ? 'bg-accent-soft' : ''}`}
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            const dropped = event.dataTransfer.files[0]
            if (dropped) void choose(dropped)
          }}
        >
          <Paperclip size={20} aria-hidden className="text-muted" />
          <p className="font-medium">{t('csv.drop')}</p>
          <p className="text-sm text-muted">{t('csv.or')}</p>
          <Button aria-describedby="import-file-hint" onClick={() => picker.current?.click()}>
            {t('csv.choose')}
          </Button>
          <input
            ref={picker}
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            hidden
            onChange={(event) => {
              const chosen = event.target.files?.[0]
              // Lets the same file be chosen again after it has been fixed.
              event.target.value = ''
              if (chosen) void choose(chosen)
            }}
          />
          <p id="import-file-hint" className="text-sm text-muted">
            {t('csv.fileHint')}
          </p>
        </div>
      </>
    )
  } else if (!run) {
    const { headers, rows } = file.sheet
    const summary = (
      <p className="font-medium">
        {file.name} · {t('csv.rowsFound', { count: rows.length })}
      </p>
    )
    if (!checking) {
      const named = hasName(mapping)
      body = (
        <>
          {summary}
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-3 text-sm text-muted">{t('csv.columns')}</legend>
            {headers.map((header, column) => {
              const sample = rows.find((row) => row.cells[column])?.cells[column]
              const id = `import-column-${column}`
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: columns never move, and headers may repeat.
                <div key={column} className="grid gap-1 sm:grid-cols-[1fr_auto_1fr] sm:items-center sm:gap-3">
                  <label htmlFor={id} className="min-w-0 text-sm">
                    <span className="block truncate font-medium">
                      {header || t('csv.column', { number: column + 1 })}
                    </span>
                    <span className="block truncate text-muted">{sample}</span>
                  </label>
                  <ArrowRight size={16} aria-hidden className="hidden text-muted sm:block" />
                  <select
                    id={id}
                    value={mapping[column] ?? 'skip'}
                    onChange={(event) => setMapping(assign(mapping, column, event.target.value as Target))}
                    className="min-h-10 rounded-lg border border-control bg-surface px-2 text-sm"
                  >
                    {targets.map((target) => (
                      <option key={target} value={target}>
                        {t(`csv.field.${target}`)}
                      </option>
                    ))}
                  </select>
                </div>
              )
            })}
          </fieldset>
          {!named && (
            <p role="alert" className="text-sm text-danger">
              {t('csv.needName')}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setFile(null)}>
              {t('csv.back')}
            </Button>
            <Button disabled={!named} onClick={() => setChecking(true)}>
              {t('csv.check')}
            </Button>
          </div>
        </>
      )
    } else {
      const preview = rows.slice(0, previewRows).map((row) => ({ line: row.line, ...toImportRow(row.cells, mapping) }))
      body = (
        <>
          {summary}
          <Scroller label={t('csv.preview')}>
            <table className="w-full text-left text-sm">
              <caption className="mb-2 text-left text-muted">{t('csv.preview')}</caption>
              <thead className="text-muted">
                <tr>
                  {(['name', 'company', 'email', 'phone', 'telegram', 'comment'] as const).map((field) => (
                    <th key={field} scope="col" className="border-b border-line py-1 pr-4 font-medium">
                      {t(`csv.field.${field}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.map((row) => (
                  <tr key={row.line} className="border-b border-line align-top">
                    <td className="py-1 pr-4">{row.name || <span className="text-danger">{t('csv.noName')}</span>}</td>
                    <td className="py-1 pr-4">{row.company}</td>
                    <td className="py-1 pr-4">{row.emails.join(', ')}</td>
                    <td className="py-1 pr-4">{row.phones.join(', ')}</td>
                    <td className="py-1 pr-4">{row.telegram}</td>
                    <td className="max-w-48 truncate py-1 pr-4">{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroller>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setChecking(false)}>
              {t('csv.back')}
            </Button>
            <Button
              onClick={() =>
                void send(file.sheet, { done: 0, imported: 0, skipped: [], dropped: [], status: 'running' })
              }
            >
              {t('csv.start', { count: rows.length })}
            </Button>
          </div>
        </>
      )
    }
  } else {
    const total = file.sheet.rows.length
    const number = (value: number) => value.toLocaleString(i18n.language)
    body = running ? (
      <>
        <progress className="h-2 w-full accent-accent" max={total} value={run.done} aria-label={t('csv.progress')} />
        <p role="status" className="text-sm">
          {t('csv.processed', { done: number(run.done), count: total })}
        </p>
        <div className="flex justify-end">
          <Button
            variant="outline"
            onClick={() => {
              stop.current = true
            }}
          >
            {t('csv.stop')}
          </Button>
        </div>
      </>
    ) : (
      <>
        {run.status !== 'finished' && (
          <div role="alert" className="flex flex-col gap-1 text-sm text-danger">
            <p>{t(run.status === 'failed' ? 'csv.failed' : 'csv.stopped', { count: total - run.done })}</p>
            {/* Only the answer may have been lost. */}
            {run.status === 'failed' && <p>{t('csv.maybeSaved')}</p>}
          </div>
        )}
        <div role="status">
          <dl className="grid grid-cols-2 gap-3">
            {[
              [t('csv.created'), run.imported],
              [t('csv.notImported'), run.skipped.length],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-line p-3">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{number(value as number)}</dd>
              </div>
            ))}
          </dl>
        </div>
        {run.skipped.length > 0 && (
          <Report
            title={t('csv.report')}
            rows={run.skipped.map((s) => ({ line: s.line, why: t(`csv.reason.${s.reason}`), value: culprit(s) }))}
          />
        )}
        {run.dropped.length > 0 && (
          <Report
            title={t('csv.droppedReport')}
            rows={run.dropped.map((d) => ({
              line: d.line,
              why: whyDropped(d),
              value: d.problems.flatMap((p) => p.values).join(', '),
            }))}
          />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {run.skipped.length > 0 && (
            <Button
              variant="outline"
              onClick={() =>
                downloadRows(
                  'nytka-skipped.csv',
                  file.sheet,
                  run.skipped.map((s) => ({ cells: s.cells, why: t(`csv.reason.${s.reason}`) })),
                )
              }
            >
              {t('csv.downloadSkipped')}
            </Button>
          )}
          {/* A file of their own: these contacts exist, so importing them again could create them twice. */}
          {run.dropped.length > 0 && (
            <Button
              variant="outline"
              onClick={() =>
                downloadRows(
                  'nytka-left-out.csv',
                  file.sheet,
                  run.dropped.map((d) => ({ cells: d.cells, why: whyDropped(d) })),
                )
              }
            >
              {t('csv.downloadDropped')}
            </Button>
          )}
          {run.status !== 'finished' && (
            <Button variant="outline" onClick={() => void send(file.sheet, run)}>
              {t('csv.resume')}
            </Button>
          )}
          <Button onClick={onClose}>{t('csv.done')}</Button>
        </div>
      </>
    )
  }

  // Closing mid-way would hide what was and was not imported; "Stop" is the way out.
  const keepOpen = (event: Event) => {
    if (running) event.preventDefault()
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !running && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={keepOpen}
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            returnFocus()
          }}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[min(42rem,calc(100vw-1rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title ref={title} tabIndex={-1} className="text-lg font-semibold">
              {t('csv.title')}
            </Dialog.Title>
            {!running && (
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label={t('csv.close')}>
                  <X size={20} aria-hidden />
                </Button>
              </Dialog.Close>
            )}
          </div>
          <ol aria-label={t('csv.steps')} className="flex flex-wrap gap-2 text-xs">
            {(['file', 'columns', 'check', 'report'] as const).map((name, i) => (
              <li
                key={name}
                aria-current={name === step ? 'step' : undefined}
                className="rounded-full border border-line px-2.5 py-1 text-muted aria-[current]:bg-accent-soft aria-[current]:font-medium aria-[current]:text-ink"
              >
                {i + 1}. {t(`csv.step.${name}`)}
              </li>
            ))}
          </ol>
          {body}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Report({ title, rows }: { title: string; rows: { line: number; why: string; value: string }[] }) {
  const { t } = useTranslation()
  return (
    <>
      <Scroller label={title}>
        <h3 className="mb-2 font-medium">{title}</h3>
        <ul className="divide-y divide-line text-sm">
          {rows.slice(0, reportRows).map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row may appear twice, and the list never reorders.
            <li key={index} className="flex gap-3 py-2">
              <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-muted" />
              <div className="min-w-0">
                <p>
                  {t('csv.line', { line: row.line })}: {row.why}
                </p>
                <p className="truncate text-muted">{row.value}</p>
              </div>
            </li>
          ))}
        </ul>
      </Scroller>
      {rows.length > reportRows && (
        <p className="text-sm text-muted">{t('csv.moreInFile', { count: rows.length - reportRows })}</p>
      )}
    </>
  )
}

/** A wide table scrolls sideways, which keyboard users can only do if it takes focus. */
function Scroller({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: see above.
    <section aria-label={label} tabIndex={0} className="shrink-0 overflow-x-auto">
      {children}
    </section>
  )
}
