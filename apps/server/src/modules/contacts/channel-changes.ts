import type { channelAddSchema, channelRemoveSchema, channelRestoreSchema, channelUpdateSchema } from '@nytka/shared'
import { channelInputSchema } from '@nytka/shared'
import { maxContactChannels } from '@nytka/shared/constants'
import { TRPCError } from '@trpc/server'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { channelsOf, contactSearchText, normalizeChannel } from './channels.ts'
import { contact, contactChannel } from './schema.ts'

/**
 * Runs one change to a contact's channels with the contact locked, then brings what depends on them up to date:
 * one primary per kind, and the search text.
 */
function changeChannels<Result>(ctx: ServiceContext, contactId: string, change: (tx: Tx) => Promise<Result>) {
  return ctx.db.transaction(async (tx) => {
    const live = and(eq(contact.workspaceId, ctx.workspaceId), isNull(contact.deletedAt), eq(contact.id, contactId))
    const [current] = await tx.select({ name: contact.name }).from(contact).where(live).for('update')
    if (!current) throw new TRPCError({ code: 'NOT_FOUND' })
    const result = await change(tx)
    // A kind left without a primary gets its oldest channel.
    await tx.execute(sql`update ${contactChannel} set is_primary = true where id in (
      select distinct on (kind) id from ${contactChannel}
      where workspace_id = ${ctx.workspaceId} and contact_id = ${contactId} and kind not in (
        select kind from ${contactChannel} where contact_id = ${contactId} and is_primary)
      order by kind, id)`)
    await tx
      .update(contact)
      .set({ searchText: contactSearchText(current.name, await channelsOf(tx, ctx, contactId)), updatedAt: new Date() })
      .where(live)
    return result
  })
}

const one = (ctx: ServiceContext, { contactId, channelId }: { contactId: string; channelId: string }) =>
  and(
    eq(contactChannel.workspaceId, ctx.workspaceId),
    eq(contactChannel.contactId, contactId),
    eq(contactChannel.id, channelId),
  )

async function assertRoom(tx: Tx, ctx: ServiceContext, contactId: string) {
  if ((await channelsOf(tx, ctx, contactId)).length >= maxContactChannels)
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'TOO_MANY_CHANNELS' })
}

export const addChannel = (ctx: ServiceContext, { contactId, kind, value }: z.infer<typeof channelAddSchema>) =>
  changeChannels(ctx, contactId, async (tx) => {
    await assertRoom(tx, ctx, contactId)
    await tx.insert(contactChannel).values({
      workspaceId: ctx.workspaceId,
      contactId,
      kind,
      value,
      normalized: normalizeChannel({ kind, value }),
      vouched: ctx.role === 'owner',
    })
  })

export const updateChannel = (ctx: ServiceContext, input: z.infer<typeof channelUpdateSchema>) =>
  changeChannels(ctx, input.contactId, async (tx) => {
    const [current] = await tx.select({ kind: contactChannel.kind }).from(contactChannel).where(one(ctx, input))
    // Removed by someone else in the meantime.
    if (!current) throw new TRPCError({ code: 'NOT_FOUND' })
    const checked = channelInputSchema.safeParse({ kind: current.kind, value: input.value })
    if (!checked.success) throw new TRPCError({ code: 'BAD_REQUEST', message: 'INVALID_CHANNEL' })
    const normalized = normalizeChannel(checked.data)
    await tx
      .update(contactChannel)
      .set({
        value: input.value,
        normalized,
        // A member who changes an address puts in one of their own; writing the same one differently does not.
        vouched:
          ctx.role === 'owner' || sql`${contactChannel.vouched} and ${contactChannel.normalized} = ${normalized}`,
      })
      .where(one(ctx, input))
  })

/** Returns what was removed, for Undo to put back. Removing it a second time is not an error. */
export const removeChannel = (ctx: ServiceContext, input: z.infer<typeof channelRemoveSchema>) =>
  changeChannels(ctx, input.contactId, async (tx) => {
    const [removed] = await tx.delete(contactChannel).where(one(ctx, input)).returning({
      kind: contactChannel.kind,
      value: contactChannel.value,
      primary: contactChannel.isPrimary,
      vouched: contactChannel.vouched,
    })
    return removed ?? null
  })

export const restoreChannel = (ctx: ServiceContext, input: z.infer<typeof channelRestoreSchema>) =>
  changeChannels(ctx, input.contactId, async (tx) => {
    const { contactId, channelId, kind, value, primary } = input
    // Already back: a second Undo or a retried request changes nothing, even with no room left.
    const [back] = await tx.select({ id: contactChannel.id }).from(contactChannel).where(one(ctx, input))
    if (back) return
    await assertRoom(tx, ctx, contactId)
    if (primary)
      await tx
        .update(contactChannel)
        .set({ isPrimary: false })
        .where(
          and(
            eq(contactChannel.workspaceId, ctx.workspaceId),
            eq(contactChannel.contactId, contactId),
            eq(contactChannel.kind, kind),
          ),
        )
    // The old id puts it back in its old place, and makes a second Undo harmless.
    await tx
      .insert(contactChannel)
      .values({
        id: channelId,
        workspaceId: ctx.workspaceId,
        contactId,
        kind,
        value,
        normalized: normalizeChannel({ kind, value }),
        isPrimary: primary,
        // What a member sends is not taken on trust. The owner's Undo puts back what was there.
        vouched: ctx.role === 'owner' && (input.vouched ?? true),
      })
      .onConflictDoNothing()
  })

/** The owner takes an address as their own: from then on members see what was copied from Google about it. */
export const shareChannel = (ctx: ServiceContext, input: z.infer<typeof channelRemoveSchema>) =>
  changeChannels(ctx, input.contactId, async (tx) => {
    const rows = await tx.update(contactChannel).set({ vouched: true }).where(one(ctx, input)).returning()
    if (rows.length === 0) throw new TRPCError({ code: 'NOT_FOUND' })
  })
