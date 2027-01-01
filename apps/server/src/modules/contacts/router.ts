import {
  assignSchema,
  channelAddSchema,
  channelRemoveSchema,
  channelRestoreSchema,
  channelUpdateSchema,
  companyCreateSchema,
  companyListSchema,
  companyUpdateSchema,
  contactCreateSchema,
  contactExportSchema,
  contactFilterSchema,
  contactImportSchema,
  contactListSchema,
  contactUpdateSchema,
  duplicateSchema,
  idSchema,
  idsSchema,
  noteCreateSchema,
} from '@nytka/shared'
import { ownerProcedure, realOwnerProcedure, router, workspaceProcedure } from '../../platform/trpc.ts'
import { addChannel, removeChannel, restoreChannel, shareChannel, updateChannel } from './channel-changes.ts'
import { createCompany, getCompany, listCompanies, setCompaniesDeleted, updateCompany } from './companies.ts'
import { exportContacts } from './export.ts'
import { importContacts } from './import.ts'
import {
  addNote,
  assignContacts,
  countContacts,
  createContact,
  findDuplicates,
  getContact,
  listContacts,
  setContactsDeleted,
  updateContact,
} from './service.ts'

export const contactsRouter = router({
  list: workspaceProcedure.input(contactListSchema).query(({ ctx, input }) => listContacts(ctx.service, input)),
  count: workspaceProcedure.input(contactFilterSchema).query(({ ctx, input }) => countContacts(ctx.service, input)),
  get: workspaceProcedure.input(idSchema).query(({ ctx, input }) => getContact(ctx.service, input.id)),
  create: workspaceProcedure.input(contactCreateSchema).mutation(({ ctx, input }) => createContact(ctx.service, input)),
  update: workspaceProcedure.input(contactUpdateSchema).mutation(({ ctx, input }) => updateContact(ctx.service, input)),
  addChannel: workspaceProcedure.input(channelAddSchema).mutation(({ ctx, input }) => addChannel(ctx.service, input)),
  updateChannel: workspaceProcedure
    .input(channelUpdateSchema)
    .mutation(({ ctx, input }) => updateChannel(ctx.service, input)),
  removeChannel: workspaceProcedure
    .input(channelRemoveSchema)
    .mutation(({ ctx, input }) => removeChannel(ctx.service, input)),
  restoreChannel: workspaceProcedure
    .input(channelRestoreSchema)
    .mutation(({ ctx, input }) => restoreChannel(ctx.service, input)),
  shareChannel: ownerProcedure
    .input(channelRemoveSchema)
    .mutation(({ ctx, input }) => shareChannel(ctx.service, input)),
  delete: workspaceProcedure
    .input(idsSchema)
    .mutation(({ ctx, input }) => setContactsDeleted(ctx.service, input.ids, true)),
  restore: workspaceProcedure
    .input(idsSchema)
    .mutation(({ ctx, input }) => setContactsDeleted(ctx.service, input.ids, false)),
  assign: workspaceProcedure
    .input(assignSchema)
    .mutation(({ ctx, input }) => assignContacts(ctx.service, input.ids, input.ownerId)),
  import: realOwnerProcedure
    .input(contactImportSchema)
    .mutation(({ ctx, input }) => importContacts(ctx.service, input.rows)),
  export: ownerProcedure.input(contactExportSchema).query(({ ctx, input }) => exportContacts(ctx.service, input)),
  duplicates: workspaceProcedure.input(duplicateSchema).query(({ ctx, input }) => findDuplicates(ctx.service, input)),
  addNote: workspaceProcedure
    .input(noteCreateSchema)
    .mutation(({ ctx, input }) => addNote(ctx.service, input.record, input.body)),
})

export const companiesRouter = router({
  list: workspaceProcedure.input(companyListSchema).query(({ ctx, input }) => listCompanies(ctx.service, input)),
  get: workspaceProcedure.input(idSchema).query(({ ctx, input }) => getCompany(ctx.service, input.id)),
  create: workspaceProcedure.input(companyCreateSchema).mutation(({ ctx, input }) => createCompany(ctx.service, input)),
  update: workspaceProcedure.input(companyUpdateSchema).mutation(({ ctx, input }) => updateCompany(ctx.service, input)),
  delete: workspaceProcedure
    .input(idsSchema)
    .mutation(({ ctx, input }) => setCompaniesDeleted(ctx.service, input.ids, true)),
  restore: workspaceProcedure
    .input(idsSchema)
    .mutation(({ ctx, input }) => setCompaniesDeleted(ctx.service, input.ids, false)),
})
