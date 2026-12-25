import type { TimelineRecord } from '@nytka/shared'
import { Dialog } from 'radix-ui'
import { useRef } from 'react'
import { Toaster } from 'sonner'
import { useReturnFocus } from '../../components/return-focus.ts'
import { toasterId } from '../../lib/toaster.ts'
import { CompanyView } from './CompanyView.tsx'
import { ContactView } from './ContactView.tsx'
import { DealView } from './DealView.tsx'

/** The side panel for one contact, company or deal, opened from anywhere through the URL. */
export default function RecordPanel({ record, onClose }: { record: TimelineRecord; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  const returnFocus = useReturnFocus()
  /** Leaving a field saves it. Clicking outside closes the panel before the browser would move focus. */
  const leaveField = () => (document.activeElement as HTMLElement | null)?.blur()

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          ref={panel}
          aria-describedby={undefined}
          // Other dialogs must not be stacked on by search; this one may.
          data-record-panel
          className="fixed inset-y-0 right-0 z-40 flex w-full flex-col bg-surface shadow-2xl outline-none md:w-[47.5rem] md:border-l md:border-line"
          onCloseAutoFocus={returnFocus.onCloseAutoFocus}
          onOpenAutoFocus={(event) => {
            returnFocus.onOpenAutoFocus()
            // Start at the panel itself, not on whichever control happens to come first.
            event.preventDefault()
            panel.current?.focus()
          }}
          onPointerDownOutside={leaveField}
          onInteractOutside={(event) => {
            // A message raised before the panel opened lies over it: using it must not close the panel.
            if ((event.target as Element).closest('[data-sonner-toaster]')) event.preventDefault()
          }}
          onEscapeKeyDown={(event) => {
            // Inside an editor, Esc cancels the edit and leaves the panel open.
            if (document.activeElement?.closest('[data-editing]')) event.preventDefault()
          }}
        >
          {'contactId' in record ? (
            <ContactView key={record.contactId} id={record.contactId} onClose={onClose} />
          ) : 'companyId' in record ? (
            <CompanyView key={record.companyId} id={record.companyId} onClose={onClose} />
          ) : (
            <DealView key={record.dealId} id={record.dealId} onClose={onClose} />
          )}
          {/* Inside the dialog, so that Undo can be clicked and reached with the keyboard. */}
          <Toaster id={toasterId} position="bottom-center" />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
