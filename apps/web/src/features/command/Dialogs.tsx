import { useRouterState, useSearch } from '@tanstack/react-router'
import type { RecordSearch } from '../../lib/record.ts'
import { NewCompanyDialog } from '../companies/NewCompanyDialog.tsx'
import { NewContactDialog } from '../contacts/NewContactDialog.tsx'
import { usePipelines } from '../deals/data.ts'
import { NewDealDialog } from '../deals/NewDealDialog.tsx'
import { NewEmailDialog } from '../mail/NewEmailDialog.tsx'
import { TaskDialog } from '../tasks/TaskDialog.tsx'
import { HelpDialog } from './HelpDialog.tsx'
import { closeCommand, useCommandState } from './store.ts'

export default function Dialogs() {
  const { open, asked } = useCommandState()
  // A task created over a record's panel is about that record.
  const { contact, company, deal } = useSearch({ strict: false }) as RecordSearch
  const link = contact ? { contactId: contact } : company ? { companyId: company } : deal ? { dealId: deal } : undefined
  // On the deals page a new deal goes into the pipeline on screen: the one in the address, or else the first.
  const { pipeline } = useSearch({ strict: false }) as { pipeline?: string }
  const onDeals = useRouterState({ select: (s) => s.location.pathname === '/deals' })
  const { pipelines } = usePipelines(open === 'deal')
  const shown = pipelines?.find((p) => p.id === pipeline) ?? pipelines?.[0]
  const onOpenChange = (next: boolean) => {
    if (!next) closeCommand()
  }

  return (
    <>
      {asked.includes('contact') && <NewContactDialog open={open === 'contact'} onOpenChange={onOpenChange} />}
      {asked.includes('company') && <NewCompanyDialog open={open === 'company'} onOpenChange={onOpenChange} />}
      {asked.includes('deal') && (
        <NewDealDialog
          open={open === 'deal'}
          onOpenChange={onOpenChange}
          pipelineId={onDeals ? shown?.id : undefined}
        />
      )}
      {asked.includes('task') && <TaskDialog open={open === 'task'} onOpenChange={onOpenChange} preset={{ link }} />}
      {/* Over a contact's panel, the letter is to them. */}
      {asked.includes('email') && (
        <NewEmailDialog open={open === 'email'} onOpenChange={onOpenChange} contactId={contact} />
      )}
      <HelpDialog open={open === 'help'} onOpenChange={onOpenChange} />
    </>
  )
}
