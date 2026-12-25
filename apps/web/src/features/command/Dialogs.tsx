import { useSearch } from '@tanstack/react-router'
import type { RecordSearch } from '../../lib/record.ts'
import { NewCompanyDialog } from '../companies/NewCompanyDialog.tsx'
import { NewContactDialog } from '../contacts/NewContactDialog.tsx'
import { NewDealDialog } from '../deals/NewDealDialog.tsx'
import { TaskDialog } from '../tasks/TaskDialog.tsx'
import { HelpDialog } from './HelpDialog.tsx'
import { closeCommand, useCommandState } from './store.ts'

export default function Dialogs() {
  const { open, asked } = useCommandState()
  // A task created over a record's panel is about that record.
  const { contact, company, deal } = useSearch({ strict: false }) as RecordSearch
  const link = contact ? { contactId: contact } : company ? { companyId: company } : deal ? { dealId: deal } : undefined
  const onOpenChange = (next: boolean) => {
    if (!next) closeCommand()
  }

  return (
    <>
      {asked.includes('contact') && <NewContactDialog open={open === 'contact'} onOpenChange={onOpenChange} />}
      {asked.includes('company') && <NewCompanyDialog open={open === 'company'} onOpenChange={onOpenChange} />}
      {asked.includes('deal') && <NewDealDialog open={open === 'deal'} onOpenChange={onOpenChange} />}
      {asked.includes('task') && <TaskDialog open={open === 'task'} onOpenChange={onOpenChange} preset={{ link }} />}
      <HelpDialog open={open === 'help'} onOpenChange={onOpenChange} />
    </>
  )
}
