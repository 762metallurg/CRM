import {
  assignSchema,
  dealBoardSchema,
  dealContactSchema,
  dealCreateSchema,
  dealListSchema,
  dealMoveSchema,
  dealNoteSchema,
  dealStatusSchema,
  dealUpdateSchema,
  idSchema,
  idsSchema,
  pipelineCreateSchema,
  pipelineRenameSchema,
  stageAddSchema,
  stageDeleteSchema,
  stageReorderSchema,
  stageUpdateSchema,
} from '@nytka/shared'
import { ownerProcedure, router, workspaceProcedure } from '../../platform/trpc.ts'
import {
  addStage,
  createPipeline,
  deletePipeline,
  deleteStage,
  ensurePipeline,
  listPipelines,
  renamePipeline,
  reorderStages,
  restorePipeline,
  updateStage,
} from './pipelines.ts'
import {
  addDealContact,
  addDealNote,
  assignDeals,
  createDeal,
  getBoard,
  getDeal,
  listDeals,
  moveDeal,
  removeDealContact,
  setDealStatus,
  setDealsDeleted,
  updateDeal,
} from './service.ts'

export const pipelinesRouter = router({
  list: workspaceProcedure.query(({ ctx }) => listPipelines(ctx.service)),
  // Open to members: it only makes the first pipeline of a workspace that has never had one.
  ensure: workspaceProcedure
    .input(pipelineCreateSchema)
    .mutation(({ ctx, input }) => ensurePipeline(ctx.service, input)),
  create: ownerProcedure.input(pipelineCreateSchema).mutation(({ ctx, input }) => createPipeline(ctx.service, input)),
  rename: ownerProcedure
    .input(pipelineRenameSchema)
    .mutation(({ ctx, input }) => renamePipeline(ctx.service, input.id, input.name)),
  delete: ownerProcedure.input(idSchema).mutation(({ ctx, input }) => deletePipeline(ctx.service, input.id)),
  restore: ownerProcedure.input(idSchema).mutation(({ ctx, input }) => restorePipeline(ctx.service, input.id)),
  addStage: ownerProcedure.input(stageAddSchema).mutation(({ ctx, input }) => addStage(ctx.service, input)),
  updateStage: ownerProcedure.input(stageUpdateSchema).mutation(({ ctx, input }) => updateStage(ctx.service, input)),
  reorderStages: ownerProcedure
    .input(stageReorderSchema)
    .mutation(({ ctx, input }) => reorderStages(ctx.service, input)),
  deleteStage: ownerProcedure.input(stageDeleteSchema).mutation(({ ctx, input }) => deleteStage(ctx.service, input)),
})

export const dealsRouter = router({
  board: workspaceProcedure.input(dealBoardSchema).query(({ ctx, input }) => getBoard(ctx.service, input)),
  list: workspaceProcedure.input(dealListSchema).query(({ ctx, input }) => listDeals(ctx.service, input)),
  get: workspaceProcedure.input(idSchema).query(({ ctx, input }) => getDeal(ctx.service, input.id)),
  create: workspaceProcedure.input(dealCreateSchema).mutation(({ ctx, input }) => createDeal(ctx.service, input)),
  update: workspaceProcedure.input(dealUpdateSchema).mutation(({ ctx, input }) => updateDeal(ctx.service, input)),
  move: workspaceProcedure
    .input(dealMoveSchema)
    .mutation(({ ctx, input }) => moveDeal(ctx.service, input.id, input.stageId)),
  setStatus: workspaceProcedure.input(dealStatusSchema).mutation(({ ctx, input }) => setDealStatus(ctx.service, input)),
  addContact: workspaceProcedure
    .input(dealContactSchema)
    .mutation(({ ctx, input }) => addDealContact(ctx.service, input.dealId, input.contactId)),
  removeContact: workspaceProcedure
    .input(dealContactSchema)
    .mutation(({ ctx, input }) => removeDealContact(ctx.service, input.dealId, input.contactId)),
  addNote: workspaceProcedure
    .input(dealNoteSchema)
    .mutation(({ ctx, input }) => addDealNote(ctx.service, input.dealId, input.body)),
  delete: workspaceProcedure
    .input(idsSchema)
    .mutation(({ ctx, input }) => setDealsDeleted(ctx.service, input.ids, true)),
  restore: workspaceProcedure
    .input(idsSchema)
    .mutation(({ ctx, input }) => setDealsDeleted(ctx.service, input.ids, false)),
  assign: workspaceProcedure
    .input(assignSchema)
    .mutation(({ ctx, input }) => assignDeals(ctx.service, input.ids, input.ownerId)),
})
