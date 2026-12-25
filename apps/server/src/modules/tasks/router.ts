import { idSchema, idsSchema, taskCreateSchema, taskDoneSchema, taskListSchema, taskUpdateSchema } from '@nytka/shared'
import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { createTask, getTask, listTasks, setTaskDone, setTasksDeleted, updateTask } from './service.ts'

export const tasksRouter = router({
  list: workspaceProcedure.input(taskListSchema).query(({ ctx, input }) => listTasks(ctx.service, input)),
  get: workspaceProcedure.input(idSchema).query(({ ctx, input }) => getTask(ctx.service, input.id)),
  create: workspaceProcedure.input(taskCreateSchema).mutation(({ ctx, input }) => createTask(ctx.service, input)),
  update: workspaceProcedure.input(taskUpdateSchema).mutation(({ ctx, input }) => updateTask(ctx.service, input)),
  setDone: workspaceProcedure
    .input(taskDoneSchema)
    .mutation(({ ctx, input }) => setTaskDone(ctx.service, input.id, input.done)),
  delete: workspaceProcedure
    .input(idsSchema)
    .mutation(({ ctx, input }) => setTasksDeleted(ctx.service, input.ids, true)),
  restore: workspaceProcedure
    .input(idsSchema)
    .mutation(({ ctx, input }) => setTasksDeleted(ctx.service, input.ids, false)),
})
