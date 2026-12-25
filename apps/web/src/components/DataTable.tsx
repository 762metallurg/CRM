import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '../lib/cn.ts'
import { useListKeys } from './list-keys.ts'
import { Button } from './ui/button.tsx'

export const cellClass = 'px-3 py-2 align-middle'

interface Props<Row> {
  label: string
  rows: Row[]
  rowId: (row: Row) => string
  /** The `th` cells. */
  head: ReactNode
  /** The `td` cells. One control per row carries `data-row-open`: J and K focus it. */
  cells: (row: Row) => ReactNode
  isSelected?: (row: Row) => boolean
  onOpen: (row: Row) => void
  /** First load: skeleton rows instead of data. */
  loading: boolean
  hasMore: boolean
  loadingMore: boolean
  moreFailed: boolean
  onLoadMore: () => void
  /** Above the header row, and stays on screen with it. */
  toolbar?: ReactNode
  summary: ReactNode
  text: { shortcuts: string; loading: string; moreFailed: string; retry: string }
}

/** A long list as a real table that only renders the rows near the screen, scrolling with the page. */
export function DataTable<Row>(props: Props<Row>) {
  const { rows, rowId, loading, hasMore, loadingMore, moreFailed, onLoadMore, text } = props
  const body = useRef<HTMLTableSectionElement>(null)
  const [offset, setOffset] = useState(0)

  // What is above the list changes height (selection bar, filters wrapping), so measure after every render.
  useLayoutEffect(() => {
    if (body.current) setOffset(Math.round(body.current.getBoundingClientRect().top + window.scrollY))
  })

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => 45,
    getItemKey: (index) => {
      const row = rows[index]
      return row ? rowId(row) : index
    },
    overscan: 10,
    scrollMargin: offset,
    // Keeps a focused row clear of the sticky header and footer (WCAG 2.4.11).
    scrollPaddingStart: 100,
    scrollPaddingEnd: 60,
  })
  const items = virtualizer.getVirtualItems()
  const lastIndex = items.at(-1)?.index ?? 0

  useEffect(() => {
    if (hasMore && !loadingMore && !moreFailed && lastIndex >= rows.length - 10) onLoadMore()
  }, [hasMore, loadingMore, moreFailed, lastIndex, rows.length, onLoadMore])

  const shortcuts = useListKeys((step) => {
    const focused = document.activeElement?.closest('tr[data-index]')
    const current = focused && body.current?.contains(focused) ? Number(focused.getAttribute('data-index')) : -1
    const next = Math.max(0, Math.min(rows.length - 1, current + step))
    if (!rows.length) return
    virtualizer.scrollToIndex(next)
    const focus = (attempts: number) => {
      const target = body.current?.querySelector<HTMLElement>(`tr[data-index="${next}"] [data-row-open]`)
      if (target) target.focus({ preventScroll: true })
      else if (attempts) requestAnimationFrame(() => focus(attempts - 1))
    }
    focus(10)
  })

  const openFromClick = (event: MouseEvent, row: Row) => {
    // Controls inside the row do their own thing, and selecting text is not a click.
    if ((event.target as Element).closest('a,button,input,label') || window.getSelection()?.toString()) return
    props.onOpen(row)
  }

  const before = (items[0]?.start ?? offset) - offset
  const after = virtualizer.getTotalSize() - ((items.at(-1)?.end ?? offset) - offset)
  const spacer = (height: number) =>
    height > 0 && (
      <tr aria-hidden>
        <td style={{ height, padding: 0 }} />
      </tr>
    )

  return (
    <div className="mt-4 rounded-xl border border-line bg-surface">
      {props.toolbar && <div className="sticky top-0 z-10">{props.toolbar}</div>}
      <table
        aria-label={props.label}
        aria-busy={loading || loadingMore}
        aria-rowcount={hasMore ? -1 : rows.length + 1}
        className="w-full table-fixed border-collapse text-left text-sm"
      >
        <thead className="text-xs text-muted">
          <tr className="h-11 border-b border-line">{props.head}</tr>
        </thead>
        <tbody ref={body}>
          {loading ? (
            Array.from({ length: 8 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders that never reorder
              <tr key={index} aria-hidden className="h-11 border-b border-line">
                <td />
                <td className={cellClass}>
                  <div className="h-3.5 w-2/3 rounded bg-line motion-safe:animate-pulse" />
                </td>
              </tr>
            ))
          ) : (
            <>
              {spacer(before)}
              {items.map((item) => {
                const row = rows[item.index]
                if (!row) return null
                return (
                  // The keyboard path for a click on the row is the data-row-open button inside it.
                  <tr
                    key={item.key}
                    ref={virtualizer.measureElement}
                    data-index={item.index}
                    aria-rowindex={item.index + 2}
                    aria-selected={props.isSelected?.(row)}
                    onClick={(event) => openFromClick(event, row)}
                    className={cn(
                      'h-11 cursor-pointer border-b border-line focus-within:bg-accent-soft hover:bg-accent-soft',
                      props.isSelected?.(row) && 'bg-accent-soft',
                    )}
                  >
                    {props.cells(row)}
                  </tr>
                )
              })}
              {spacer(after)}
            </>
          )}
        </tbody>
      </table>
      {loading && (
        <p role="status" className="sr-only">
          {text.loading}
        </p>
      )}
      {moreFailed && (
        <div role="alert" className="flex items-center justify-center gap-3 p-3 text-sm">
          {text.moreFailed}
          <Button variant="outline" size="sm" onClick={onLoadMore}>
            {text.retry}
          </Button>
        </div>
      )}
      <div className="sticky bottom-0 flex min-h-10 flex-wrap items-center justify-between gap-2 rounded-b-xl bg-surface px-4 text-xs text-muted">
        <p role="status">{props.summary}</p>
        {/* Single-key shortcuts must be possible to turn off (WCAG 2.1.4). */}
        <label className="hidden min-h-8 items-center gap-2 md:flex">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={shortcuts.enabled}
            onChange={(event) => shortcuts.setEnabled(event.target.checked)}
          />
          {text.shortcuts}
        </label>
      </div>
    </div>
  )
}
