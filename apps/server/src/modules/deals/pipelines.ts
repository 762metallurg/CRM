import type {
  pipelineCreateSchema,
  stageAddSchema,
  stageDeleteSchema,
  stageReorderSchema,
  stageUpdateSchema,
} from '@nytka/shared'
import { maxPipelines, maxStages } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { deal, dealStageHistory, pipeline, stage } from './schema.ts'
import { recordStageMoves } from './service.ts'

const livePipeline = (ctx: ServiceContext) => and(eq(pipeline.workspaceId, ctx.workspaceId), isNull(pipeline.deletedAt))
const liveStage = (ctx: ServiceContext) => and(eq(stage.workspaceId, ctx.workspaceId), isNull(stage.deletedAt))

const refused = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message })
const notFound = () => new TRPCError({ code: 'NOT_FOUND' })

/** Pipelines oldest first, each with its stages in order and how many live deals each holds. */
export async function listPipelines(ctx: ServiceContext) {
  const pipelines = await ctx.db
    .select({ id: pipeline.id, name: pipeline.name })
    .from(pipeline)
    .where(livePipeline(ctx))
    .orderBy(asc(pipeline.id))
  const stages = await ctx.db
    .select({
      id: stage.id,
      pipelineId: stage.pipelineId,
      name: stage.name,
      probability: stage.probability,
      dealCount: sql<number>`(select count(*)::int from ${deal} where ${deal.workspaceId} = ${stage.workspaceId}
        and ${deal.pipelineId} = ${stage.pipelineId} and ${deal.stageId} = ${stage.id} and ${deal.deletedAt} is null)`,
    })
    .from(stage)
    // The join also makes Drizzle name the table of every column, which the subquery above relies on.
    .innerJoin(pipeline, eq(pipeline.id, stage.pipelineId))
    .where(and(liveStage(ctx), livePipeline(ctx)))
    .orderBy(asc(stage.position), asc(stage.id))
  return pipelines.map((p) => ({ ...p, stages: stages.filter((s) => s.pipelineId === p.id) }))
}

/** Changes to the set of pipelines of a workspace take turns, so that limits and "the last one" hold. */
const lockPipelines = (tx: Tx, ctx: ServiceContext) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('pipelines:' || ${ctx.workspaceId}))`)

async function insertPipeline(tx: Tx, ctx: ServiceContext, input: z.infer<typeof pipelineCreateSchema>) {
  const [row] = await tx
    .insert(pipeline)
    .values({ workspaceId: ctx.workspaceId, name: input.name })
    .returning({ id: pipeline.id })
  if (!row) throw new Error('pipeline insert returned no row')
  await tx
    .insert(stage)
    .values(input.stages.map((s, position) => ({ ...s, position, pipelineId: row.id, workspaceId: ctx.workspaceId })))
  return row
}

export const createPipeline = (ctx: ServiceContext, input: z.infer<typeof pipelineCreateSchema>) =>
  ctx.db.transaction(async (tx) => {
    await lockPipelines(tx, ctx)
    if ((await tx.$count(pipeline, livePipeline(ctx))) >= maxPipelines) throw refused('TOO_MANY_PIPELINES')
    return insertPipeline(tx, ctx, input)
  })

/** The first pipeline of a workspace, created from the given one if there is none. Safe to call again. */
export const ensurePipeline = (ctx: ServiceContext, input: z.infer<typeof pipelineCreateSchema>) =>
  ctx.db.transaction(async (tx) => {
    await lockPipelines(tx, ctx)
    const [existing] = await tx
      .select({ id: pipeline.id })
      .from(pipeline)
      .where(livePipeline(ctx))
      .orderBy(asc(pipeline.id))
      .limit(1)
    return existing ?? insertPipeline(tx, ctx, input)
  })

export async function renamePipeline(ctx: ServiceContext, id: string, name: string) {
  const rows = await ctx.db
    .update(pipeline)
    .set({ name })
    .where(and(livePipeline(ctx), eq(pipeline.id, id)))
    .returning({ id: pipeline.id })
  if (rows.length === 0) throw notFound()
}

/** Only an empty pipeline can go, and never the last one. */
export async function deletePipeline(ctx: ServiceContext, id: string) {
  await ctx.db.transaction(async (tx) => {
    await lockPipelines(tx, ctx)
    // Locking the stages keeps a deal from arriving while the pipeline is checked.
    await tx
      .select({ id: stage.id })
      .from(stage)
      .where(and(liveStage(ctx), eq(stage.pipelineId, id)))
      .for('update')
    const used = await tx.$count(
      deal,
      and(eq(deal.workspaceId, ctx.workspaceId), eq(deal.pipelineId, id), isNull(deal.deletedAt)),
    )
    if (used > 0) throw refused('PIPELINE_HAS_DEALS')
    if ((await tx.$count(pipeline, livePipeline(ctx))) <= 1) throw refused('LAST_PIPELINE')
    const rows = await tx
      .update(pipeline)
      .set({ deletedAt: new Date() })
      .where(and(livePipeline(ctx), eq(pipeline.id, id)))
      .returning({ id: pipeline.id })
    if (rows.length === 0) throw notFound()
  })
}

/** Undo of a deletion. */
export async function restorePipeline(ctx: ServiceContext, id: string) {
  await ctx.db
    .update(pipeline)
    .set({ deletedAt: null })
    .where(and(eq(pipeline.workspaceId, ctx.workspaceId), eq(pipeline.id, id)))
}

async function stagesOf(tx: Tx, ctx: ServiceContext, pipelineId: string) {
  const [owner] = await tx
    .select({ id: pipeline.id })
    .from(pipeline)
    .where(and(livePipeline(ctx), eq(pipeline.id, pipelineId)))
  if (!owner) throw notFound()
  return tx
    .select({ id: stage.id, name: stage.name, position: stage.position })
    .from(stage)
    .where(and(liveStage(ctx), eq(stage.pipelineId, pipelineId)))
    .orderBy(asc(stage.position), asc(stage.id))
}

export const addStage = (ctx: ServiceContext, input: z.infer<typeof stageAddSchema>) =>
  ctx.db.transaction(async (tx) => {
    await lockPipelines(tx, ctx)
    const stages = await stagesOf(tx, ctx, input.pipelineId)
    if (stages.length >= maxStages) throw refused('TOO_MANY_STAGES')
    const [row] = await tx
      .insert(stage)
      .values({ ...input, position: (stages.at(-1)?.position ?? -1) + 1, workspaceId: ctx.workspaceId })
      .returning({ id: stage.id })
    if (!row) throw new Error('stage insert returned no row')
    return row
  })

export async function updateStage(ctx: ServiceContext, { id, ...changes }: z.infer<typeof stageUpdateSchema>) {
  if (Object.values(changes).every((value) => value === undefined)) return
  const rows = await ctx.db
    .update(stage)
    .set(changes)
    .where(and(liveStage(ctx), eq(stage.id, id)))
    .returning({ id: stage.id })
  if (rows.length === 0) throw notFound()
}

export async function reorderStages(ctx: ServiceContext, input: z.infer<typeof stageReorderSchema>) {
  await ctx.db.transaction(async (tx) => {
    await lockPipelines(tx, ctx)
    const current = new Set((await stagesOf(tx, ctx, input.pipelineId)).map((s) => s.id))
    const wanted = new Set(input.stageIds)
    // Someone else added or removed a stage: the order sent no longer describes the pipeline.
    if (
      wanted.size !== input.stageIds.length ||
      wanted.size !== current.size ||
      !input.stageIds.every((id) => current.has(id))
    )
      throw new TRPCError({ code: 'CONFLICT', message: 'STAGES_CHANGED' })
    for (const [position, id] of input.stageIds.entries())
      await tx
        .update(stage)
        .set({ position })
        .where(and(liveStage(ctx), eq(stage.id, id)))
  })
}

export async function deleteStage(ctx: ServiceContext, { id, moveToStageId }: z.infer<typeof stageDeleteSchema>) {
  await ctx.db.transaction(async (tx) => {
    await lockPipelines(tx, ctx)
    const [current] = await tx
      .select({ pipelineId: stage.pipelineId, name: stage.name })
      .from(stage)
      .where(and(liveStage(ctx), eq(stage.id, id)))
      .for('update')
    if (!current) throw notFound()
    const stages = await stagesOf(tx, ctx, current.pipelineId)
    if (stages.length <= 1) throw refused('LAST_STAGE')

    const inStage = and(
      eq(deal.workspaceId, ctx.workspaceId),
      eq(deal.pipelineId, current.pipelineId),
      eq(deal.stageId, id),
    )
    const others = stages.filter((s) => s.id !== id)
    if (moveToStageId && !others.some((s) => s.id === moveToStageId)) throw refused('UNKNOWN_STAGE')
    if (!moveToStageId && (await tx.$count(deal, and(inStage, isNull(deal.deletedAt)))) > 0)
      throw refused('STAGE_HAS_DEALS')
    // Soft-deleted deals move too, so that restoring one does not put it into a stage that is gone.
    const target = moveToStageId ?? (others[0] as (typeof others)[number]).id
    const moved = await tx
      .update(deal)
      .set({ stageId: target, updatedAt: new Date() })
      .where(inStage)
      .returning({ id: deal.id, status: deal.status, companyId: deal.companyId, deletedAt: deal.deletedAt })
    if (moved.length > 0)
      await tx.insert(dealStageHistory).values(
        moved.map((d) => ({
          workspaceId: ctx.workspaceId,
          dealId: d.id,
          pipelineId: current.pipelineId,
          stageId: target,
          status: d.status,
          changedById: ctx.userId,
        })),
      )
    await recordStageMoves(
      tx,
      ctx,
      moved.filter((d) => !d.deletedAt),
      { from: current.name, to: (others.find((s) => s.id === target) as (typeof others)[number]).name },
    )
    await tx
      .update(stage)
      .set({ deletedAt: new Date() })
      .where(and(liveStage(ctx), eq(stage.id, id)))
  })
}
